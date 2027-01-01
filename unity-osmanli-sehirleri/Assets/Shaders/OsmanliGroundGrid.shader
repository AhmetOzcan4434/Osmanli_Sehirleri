Shader "OsmanliSehirleri/OsmanliGroundGrid"
{
    Properties
    {
        _BaseMap ("Meadow Albedo", 2D) = "white" {}
        _BumpMap ("Meadow Normal", 2D) = "bump" {}
        _BumpScale ("Normal Scale", Range(0.0, 2.0)) = 0.85
        _BaseColor ("Base Color", Color) = (0.42, 0.54, 0.28, 1.0)
        _LushTint ("Lush Meadow Tint", Color) = (0.88, 1.04, 0.84, 1.0)
        _DryTint ("Warm Dry Tint", Color) = (1.12, 1.02, 0.82, 1.0)
        _CoastColor ("Coastal Earth Color", Color) = (0.44, 0.40, 0.30, 1.0)
        _TileScale ("Texture Repeat (m)", Float) = 10.0
        _IslandSize ("Island Size XZ", Vector) = (800.0, 800.0, 0.0, 0.0)
        _GridCellSize ("Minor Grid Cell (m)", Float) = 5.0
        _GridMajorDiv ("Major Grid Interval (cells)", Float) = 8.0
        _GridStrength ("Grid Visibility", Range(0.0, 1.0)) = 1.0
        _MinorGridTint ("Minor Grid Tint", Color) = (0.70, 0.82, 0.66, 1.0)
        _MajorGridTint ("Major Grid Tint", Color) = (0.46, 0.60, 0.43, 1.0)
        _Smoothness ("Smoothness", Range(0.0, 1.0)) = 0.14
        _UseBaseMap ("Blend Albedo Texture", Range(0.0, 1.0)) = 1.0
    }

    SubShader
    {
        Tags
        {
            "RenderPipeline" = "UniversalPipeline"
            "RenderType" = "Opaque"
            "Queue" = "Geometry"
        }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile _ _ADDITIONAL_LIGHTS_VERTEX _ADDITIONAL_LIGHTS
            #pragma multi_compile_fragment _ _ADDITIONAL_LIGHT_SHADOWS
            #pragma multi_compile_fragment _ _SHADOWS_SOFT
            #pragma multi_compile_fog

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);
            TEXTURE2D(_BumpMap);
            SAMPLER(sampler_BumpMap);

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                half4 _BaseColor;
                half4 _LushTint;
                half4 _DryTint;
                half4 _CoastColor;
                float _BumpScale;
                float _TileScale;
                float4 _IslandSize;
                float _GridCellSize;
                float _GridMajorDiv;
                float _GridStrength;
                half4 _MinorGridTint;
                half4 _MajorGridTint;
                float _Smoothness;
                float _UseBaseMap;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float4 tangentOS : TANGENT;
                float2 uv : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float4 tangentWS : TEXCOORD2;
                float fogFactor : TEXCOORD3;
                float4 shadowCoord : TEXCOORD4;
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
                return lerp(
                    lerp(Hash21(i), Hash21(i + float2(1.0, 0.0)), u.x),
                    lerp(Hash21(i + float2(0.0, 1.0)), Hash21(i + float2(1.0, 1.0)), u.x),
                    u.y
                );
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
                    p = mul(rot, p) * 2.03 + float2(17.1, 9.7);
                    a *= 0.5;
                }
                return v;
            }

            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                VertexPositionInputs posInputs = GetVertexPositionInputs(IN.positionOS.xyz);
                VertexNormalInputs normInputs = GetVertexNormalInputs(IN.normalOS, IN.tangentOS);

                OUT.positionCS = posInputs.positionCS;
                OUT.positionWS = posInputs.positionWS;
                OUT.normalWS = normInputs.normalWS;
                OUT.tangentWS = float4(normInputs.tangentWS, IN.tangentOS.w);
                OUT.fogFactor = ComputeFogFactor(posInputs.positionCS.z);
                OUT.shadowCoord = GetShadowCoord(posInputs);
                return OUT;
            }

            half4 frag(Varyings IN) : SV_Target
            {
                float2 wp = IN.positionWS.xz;
                float2 worldUV = wp / max(_TileScale, 0.1);

                // Sample meadow texture (falls back gracefully when white default texture is bound)
                half3 texCol = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, worldUV).rgb;
                half3 baseAlbedo = lerp(_BaseColor.rgb, texCol * _BaseColor.rgb, _UseBaseMap);

                // World-space macro FBM anti-tiling variation (matches env-pbr.js createGroundMaterial)
                float macro1 = Fbm3(wp * 0.011);
                float macro2 = Fbm3(wp * 0.037 + float2(31.4, 17.8));
                float microTuft = ValueNoise(wp * 0.45 + float2(7.3, 19.1));

                half3 macroTint = lerp(_LushTint.rgb, _DryTint.rgb, smoothstep(0.32, 0.72, macro1));
                float microVar = 0.90 + 0.16 * macro2 + 0.06 * (microTuft - 0.5);
                half3 albedo = baseAlbedo * macroTint * microVar;

                // Coastal sandy/pebble shoreline transition near island edges [0..width, 0..height]
                float edgeDist = min(min(wp.x, _IslandSize.x - wp.x), min(wp.y, _IslandSize.y - wp.y));
                float perturbedEdge = edgeDist + (macro2 - 0.5) * 6.5;
                float coastMask = 1.0 - smoothstep(1.5, 16.0, perturbedEdge);
                half3 coastCol = lerp(_CoastColor.rgb, _CoastColor.rgb * 0.74, smoothstep(6.0, 0.0, perturbedEdge));
                albedo = lerp(albedo, coastCol, coastMask * 0.82);

                // Tangent-space normal perturbation
                float3 nTS = UnpackNormalScale(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, worldUV), _BumpScale);
                float3 bitangentWS = cross(IN.normalWS, IN.tangentWS.xyz) * IN.tangentWS.w;
                float3x3 tbn = float3x3(IN.tangentWS.xyz, bitangentWS, IN.normalWS);
                float3 normalWS = normalize(mul(nTS, tbn));

                // URP PBR Lighting
                InputData inputData = (InputData)0;
                inputData.positionWS = IN.positionWS;
                inputData.normalWS = normalWS;
                inputData.viewDirectionWS = GetWorldSpaceNormalizeViewDir(IN.positionWS);
                inputData.shadowCoord = IN.shadowCoord;
                inputData.fogCoord = IN.fogFactor;
                inputData.bakedGI = SampleSH(normalWS);
                inputData.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(IN.positionCS);

                SurfaceData surfaceData = (SurfaceData)0;
                surfaceData.albedo = albedo;
                surfaceData.metallic = 0.0h;
                surfaceData.smoothness = saturate(_Smoothness * (1.0 - 0.18 * macro2));
                surfaceData.occlusion = 1.0h;
                surfaceData.alpha = 1.0h;

                half4 col = UniversalFragmentPBR(inputData, surfaceData);

                // Anti-aliased fwidth 5m minor / 40m major world-space grid (matches city.js)
                if (_GridStrength > 0.001)
                {
                    float2 gCell = wp / max(_GridCellSize, 0.1);
                    float2 gMinorD = abs(frac(gCell - 0.5) - 0.5) / max(fwidth(gCell), float2(1e-5, 1e-5));
                    float minorLine = 1.0 - min(min(gMinorD.x, gMinorD.y), 1.0);

                    float2 gMajorCoord = gCell / max(_GridMajorDiv, 1.0);
                    float2 gMajorD = abs(frac(gMajorCoord - 0.5) - 0.5) / max(fwidth(gMajorCoord), float2(1e-5, 1e-5));
                    float majorLine = 1.0 - min(min(gMajorD.x, gMajorD.y), 1.0);

                    float cellPx = 1.0 / max(max(fwidth(gCell.x), fwidth(gCell.y)), 1e-5);
                    float densityFade = smoothstep(2.5, 9.0, cellPx);
                    float gCover = max(minorLine, majorLine) * densityFade * _GridStrength;

                    half3 gTint = lerp(_MinorGridTint.rgb, _MajorGridTint.rgb, majorLine);
                    col.rgb *= lerp(half3(1.0, 1.0, 1.0), gTint, gCover);
                }

                col.rgb = MixFog(col.rgb, IN.fogFactor);
                return col;
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }

            ZWrite On
            ZTest LEqual
            ColorMask 0

            HLSLPROGRAM
            #pragma vertex ShadowPassVertex
            #pragma fragment ShadowPassFragment

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"

            float3 _LightDirection;

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
            };

            Varyings ShadowPassVertex(Attributes input)
            {
                Varyings output;
                float3 positionWS = TransformObjectToWorld(input.positionOS.xyz);
                float3 normalWS = TransformObjectToWorldNormal(input.normalOS);
                output.positionCS = TransformWorldToHClip(ApplyShadowBias(positionWS, normalWS, _LightDirection));
                return output;
            }

            half4 ShadowPassFragment(Varyings input) : SV_TARGET
            {
                return 0;
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }

            ZWrite On
            ColorMask 0

            HLSLPROGRAM
            #pragma vertex DepthOnlyVertex
            #pragma fragment DepthOnlyFragment

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
            };

            Varyings DepthOnlyVertex(Attributes input)
            {
                Varyings output;
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                return output;
            }

            half4 DepthOnlyFragment(Varyings input) : SV_TARGET
            {
                return 0;
            }
            ENDHLSL
        }
    }

    FallBack "Universal Render Pipeline/Lit"
}
