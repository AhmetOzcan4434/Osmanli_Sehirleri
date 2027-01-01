Shader "OsmanliSehirleri/OsmanliWater"
{
    Properties
    {
        _DeepColor ("Deep Water Color", Color) = (0.025, 0.13, 0.24, 1.0)
        _ShallowColor ("Shallow Water Color", Color) = (0.07, 0.42, 0.45, 1.0)
        _SkyColor ("Sky Reflection Color", Color) = (0.23, 0.48, 0.77, 1.0)
        _HorizonColor ("Horizon Reflection Color", Color) = (0.86, 0.92, 0.98, 1.0)
        _SunColor ("Sun Specular Color", Color) = (1.0, 0.95, 0.86, 1.0)
        _FoamColor ("Shoreline Foam Color", Color) = (0.95, 0.98, 1.0, 1.0)
        _WaveScale ("Wave Scale", Float) = 1.0
        _WaveSpeed ("Wave Speed", Float) = 1.0
        _NormalStrength ("Normal Strength", Range(0.1, 2.5)) = 1.0
        _IslandOrigin ("Island Origin XZ", Vector) = (0.0, 0.0, 0.0, 0.0)
        _IslandSize ("Island Size XZ", Vector) = (800.0, 800.0, 0.0, 0.0)
        _EdgeFadeStart ("Edge Fade Start", Float) = 2000.0
        _EdgeFadeEnd ("Edge Fade End", Float) = 3800.0
        _NightFactor ("Night Factor", Range(0.0, 1.0)) = 0.0
    }

    SubShader
    {
        Tags
        {
            "RenderPipeline" = "UniversalPipeline"
            "RenderType" = "Transparent"
            "Queue" = "Transparent"
            "IgnoreProjector" = "True"
        }

        Pass
        {
            Name "OsmanliWaterForward"
            Tags { "LightMode" = "UniversalForward" }

            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            Cull Back

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_fog

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _DeepColor;
                half4 _ShallowColor;
                half4 _SkyColor;
                half4 _HorizonColor;
                half4 _SunColor;
                half4 _FoamColor;
                float _WaveScale;
                float _WaveSpeed;
                float _NormalStrength;
                float4 _IslandOrigin;
                float4 _IslandSize;
                float _EdgeFadeStart;
                float _EdgeFadeEnd;
                float _NightFactor;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float fogFactor : TEXCOORD1;
            };

            float Hash21(float2 p)
            {
                p = frac(p * float2(123.34, 456.21));
                p += dot(p, p + 45.32);
                return frac(p.x * p.y);
            }

            float ValueNoise(float2 p)
            {
                float2 i = floor(p);
                float2 f = frac(p);
                float2 u = f * f * (3.0 - 2.0 * f);
                float a = Hash21(i);
                float b = Hash21(i + float2(1.0, 0.0));
                float c = Hash21(i + float2(0.0, 1.0));
                float d = Hash21(i + float2(1.0, 1.0));
                return lerp(lerp(a, b, u.x), lerp(c, d, u.x), u.y);
            }

            float Fbm3(float2 p)
            {
                float v = 0.0;
                float a = 0.5;
                float2x2 rot = float2x2(0.80, -0.60, 0.60, 0.80);
                [unroll]
                for (int i = 0; i < 3; i++)
                {
                    v += a * ValueNoise(p);
                    p = mul(rot, p) * 2.07 + float2(13.7, 7.3);
                    a *= 0.5;
                }
                return v;
            }

            // Sharp-crested directional Gerstner-like wave layer: returns (dhdx, dhdz, height)
            float3 WaveLayer(float2 p, float2 dir, float wavelength, float amp, float speed, float t)
            {
                float k = 6.2831853 / max(wavelength, 0.01);
                float phase = dot(dir, p) * k + t * speed * k;
                float s = sin(phase);
                float e = exp(s - 1.0);
                float deriv = amp * k * cos(phase) * e;
                return float3(dir * deriv, amp * e);
            }

            float3 ComputeWaves(float2 p, float t, float dist)
            {
                float2 wp = p * max(_WaveScale, 0.01);
                float midFade = 1.0 - smoothstep(260.0, 1650.0, dist);
                float fineFade = 1.0 - smoothstep(75.0, 520.0, dist);
                float farDamp = 1.0 / (1.0 + dist * 0.00135);

                float3 w = float3(0.0, 0.0, 0.0);

                // Broad Bosphorus swells
                w += WaveLayer(wp, normalize(float2( 0.86,  0.51)), 46.0, 0.34, 2.6, t);
                w += WaveLayer(wp, normalize(float2(-0.62,  0.78)), 31.0, 0.25, 2.2, t);
                w += WaveLayer(wp, normalize(float2( 0.28, -0.96)), 21.0, 0.18, 1.9, t);

                // Medium wind chop
                if (midFade > 0.001)
                {
                    float3 mid = float3(0.0, 0.0, 0.0);
                    mid += WaveLayer(wp, normalize(float2(-0.93, -0.37)), 13.5, 0.11, 1.65, t);
                    mid += WaveLayer(wp, normalize(float2( 0.72, -0.69)),  8.4, 0.072, 1.45, t);
                    mid += WaveLayer(wp, normalize(float2(-0.41,  0.91)),  5.2, 0.045, 1.25, t);
                    w += mid * midFade;
                }

                // Fine procedural FBM capillary ripples
                if (fineFade > 0.001)
                {
                    float2 rp1 = wp * 0.30 + float2(t * 0.34, t * 0.21);
                    float2 rp2 = wp * 0.58 + float2(-t * 0.27, t * 0.39);
                    float eps = 0.22;
                    float h0 = Fbm3(rp1) * 0.6 + Fbm3(rp2) * 0.4;
                    float hx = Fbm3(rp1 + float2(eps, 0.0)) * 0.6 + Fbm3(rp2 + float2(eps, 0.0)) * 0.4;
                    float hz = Fbm3(rp1 + float2(0.0, eps)) * 0.6 + Fbm3(rp2 + float2(0.0, eps)) * 0.4;
                    float2 rGrad = float2(hx - h0, hz - h0) / eps;
                    w.xy += rGrad * 0.13 * fineFade;
                    w.z += h0 * 0.08 * fineFade;
                }

                w.xy *= farDamp * _NormalStrength;
                return w;
            }

            // Signed distance to the rectangular island [_IslandOrigin.xy, _IslandOrigin.xy + _IslandSize.xy]
            float IslandSDF(float2 xz)
            {
                float2 halfSize = _IslandSize.xy * 0.5;
                float2 center = _IslandOrigin.xy + halfSize;
                float2 p = xz - center;
                float2 q = abs(p) - halfSize;
                return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
            }

            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                VertexPositionInputs posInputs = GetVertexPositionInputs(IN.positionOS.xyz);
                OUT.positionCS = posInputs.positionCS;
                OUT.positionWS = posInputs.positionWS;
                OUT.fogFactor = ComputeFogFactor(posInputs.positionCS.z);
                return OUT;
            }

            half4 frag(Varyings IN) : SV_Target
            {
                float t = _Time.y * _WaveSpeed;
                float3 toCam = _WorldSpaceCameraPos - IN.positionWS;
                float dist = length(toCam);
                float3 V = toCam / max(dist, 0.0001);

                Light mainLight = GetMainLight();
                float3 L = normalize(mainLight.direction);
                float sunElev = saturate(L.y);
                float sunVis = smoothstep(-0.04, 0.08, L.y);

                // 1. Multi-layered animated wave normal
                float3 waveData = ComputeWaves(IN.positionWS.xz, t, dist);
                float3 N = normalize(float3(-waveData.x, 1.0, -waveData.y));

                // 2. Island coastal SDF -> shallow water & animated shoreline foam
                float shoreDist = IslandSDF(IN.positionWS.xz);
                float shallowMask = smoothstep(40.0, 0.0, shoreDist);

                float foamFade = 1.0 - smoothstep(420.0, 1350.0, dist);
                float foamMask = 0.0;
                if (shoreDist < 18.0 && shoreDist > -2.0 && foamFade > 0.001)
                {
                    float nLow = Fbm3(IN.positionWS.xz * 0.095 + float2(t * 0.07, -t * 0.05));
                    float nHigh = Fbm3(IN.positionWS.xz * 0.38 - float2(t * 0.14, t * 0.12));
                    float dPerturbed = shoreDist + (nLow - 0.5) * 3.4;

                    float edgeBand = smoothstep(2.8, 0.0, dPerturbed) * (0.60 + 0.40 * nHigh);
                    float lapPhase = sin(dPerturbed * 1.1 - t * 2.1 + nLow * 4.2);
                    float shoreZone = smoothstep(12.5, 0.8, dPerturbed) * smoothstep(-0.8, 0.3, shoreDist);
                    float laceCrest = shoreZone * smoothstep(0.32, 0.82, lapPhase * 0.45 + nHigh * 0.72) * 0.62;

                    foamMask = saturate(max(edgeBand, laceCrest)) * 0.86 * foamFade;
                }

                // 3. Sun / moon color
                float3 daySunCol = lerp(float3(1.0, 0.52, 0.24), _SunColor.rgb, smoothstep(0.05, 0.45, sunElev));
                float3 moonCol = float3(0.55, 0.68, 0.92);
                float3 lightCol = lerp(daySunCol, moonCol, _NightFactor);

                // 4. Fresnel sky reflection
                float3 R = reflect(-V, N);
                float reflY = saturate(R.y);
                float3 skyRefl = lerp(_HorizonColor.rgb, _SkyColor.rgb, pow(reflY, 0.55));
                float rDotL = max(dot(R, L), 0.0);
                skyRefl += lightCol * pow(rDotL, 10.0) * 0.26 * sunVis;

                float NdotV = max(dot(N, V), 0.001);
                float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
                fresnel = clamp(fresnel * 0.90, 0.02, 0.94);

                // 5. Deep / shallow Bosphorus water body color + subsurface scatter
                float3 waterBody = lerp(_DeepColor.rgb, _ShallowColor.rgb, shallowMask * 0.85);
                float NdotL = max(dot(N, L), 0.0);
                float ambient = lerp(lerp(0.28, 0.62, sunElev), 0.14, _NightFactor);
                waterBody *= (ambient + 0.58 * NdotL * sunVis);

                float sss = pow(max(dot(V, -L + N * 0.45), 0.0), 3.0)
                          * saturate(waveData.z * 0.9 + 0.15) * sunVis * (1.0 - _NightFactor * 0.85);
                waterBody += float3(0.03, 0.24, 0.28) * sss * (0.45 + 0.55 * shallowMask);

                float3 color = lerp(waterBody, skyRefl, fresnel);

                // 6. Blend shoreline foam
                float3 foamCol = lerp(_HorizonColor.rgb * 0.75 + 0.25, _FoamColor.rgb, 0.65);
                foamCol *= lerp(0.48 + 0.52 * sunVis, 0.22, _NightFactor);
                color = lerp(color, foamCol, foamMask);

                // 7. Crisp sun / moon glitter (dual-lobe specular)
                float3 H = normalize(L + V);
                float NdotH = max(dot(N, H), 0.0);
                float glitterDamp = 1.0 - smoothstep(900.0, 3200.0, dist) * 0.65;
                float specTight = pow(NdotH, 340.0) * 3.6 * glitterDamp;
                float specBroad = pow(NdotH, 38.0) * 0.30;
                float glintStrength = lerp(1.0, 0.55, _NightFactor);
                color += lightCol * (specTight + specBroad) * sunVis * glintStrength * (1.0 - foamMask * 0.85);

                // 8. URP horizon fog + smooth radial edge dissolve into Sky
                color = MixFog(color, IN.fogFactor);

                float2 islandCenter = _IslandOrigin.xy + _IslandSize.xy * 0.5;
                float radialDist = length(IN.positionWS.xz - islandCenter);
                float edgeFade = smoothstep(_EdgeFadeStart, _EdgeFadeEnd, radialDist);
                float alpha = 1.0 - saturate(edgeFade);
                alpha = alpha * alpha * (3.0 - 2.0 * alpha);
                clip(alpha - 0.002);

                return half4(color, alpha);
            }
            ENDHLSL
        }
    }

    FallBack Off
}
