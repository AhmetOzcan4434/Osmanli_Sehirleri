Shader "OsmanliSehirleri/ArnavutKaldirimi"
{
    Properties
    {
        _BaseMap ("Cobble Albedo", 2D) = "white" {}
        _BumpMap ("Cobble Normal", 2D) = "bump" {}
        _BumpScale ("Normal Scale", Range(0.0, 2.5)) = 1.25
        _RoughnessMap ("Roughness Map", 2D) = "white" {}
        _BaseColor ("Base Tint", Color) = (1.0, 1.0, 1.0, 1.0)
        _Smoothness ("Base Smoothness", Range(0.0, 1.0)) = 0.38
        _Metallic ("Metallic", Range(0.0, 1.0)) = 0.02
        _Wetness ("Rain Wetness", Range(0.0, 1.0)) = 0.0
        _WeatheringStrength ("World Weathering", Range(0.0, 1.0)) = 1.0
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
            TEXTURE2D(_RoughnessMap);
            SAMPLER(sampler_RoughnessMap);

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                half4 _BaseColor;
                float _BumpScale;
                float _Smoothness;
                float _Metallic;
                float _Wetness;
                float _WeatheringStrength;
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
                float2 uv : TEXCOORD3;
                float fogFactor : TEXCOORD4;
                float4 shadowCoord : TEXCOORD5;
            };

            float CobbleHash21(float2 p)
            {
                p = frac(p * float2(123.34, 456.21));
                p += dot(p, p + 45.32);
                return frac(p.x * p.y);
            }

            float CobbleNoise(float2 p)
            {
                float2 i = floor(p);
                float2 f = frac(p);
                f = f * f * (3.0 - 2.0 * f);
                float a = CobbleHash21(i);
                float b = CobbleHash21(i + float2(1.0, 0.0));
                float c = CobbleHash21(i + float2(0.0, 1.0));
                float d = CobbleHash21(i + float2(1.0, 1.0));
                return lerp(lerp(a, b, f.x), lerp(c, d, f.x), f.y);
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
                OUT.uv = TRANSFORM_TEX(IN.uv, _BaseMap);
                OUT.fogFactor = ComputeFogFactor(posInputs.positionCS.z);
                OUT.shadowCoord = GetShadowCoord(posInputs);
                return OUT;
            }

            half4 frag(Varyings IN) : SV_Target
            {
                float2 wp = IN.positionWS.xz;

                half3 albedo = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, IN.uv).rgb * _BaseColor.rgb;
                float roughSample = SAMPLE_TEXTURE2D(_RoughnessMap, sampler_RoughnessMap, IN.uv).r;

                // Multi-scale world-space weathering (12m, 23m, 37m wavelengths matching tiles.js)
                float n12 = CobbleNoise(wp * 0.083 + float2(3.1, 7.4));
                float n23 = CobbleNoise(wp * 0.043 + float2(19.7, 5.2));
                float n37 = CobbleNoise(wp * 0.027 + float2(11.3, 29.1));

                float macroLum = 0.91 + 0.18 * (0.55 * n23 + 0.45 * n37);
                half3 batchTint = lerp(half3(0.96, 0.98, 1.03), half3(1.04, 1.00, 0.95), n37);
                half3 weatheredAlbedo = albedo * macroLum * batchTint;

                // Subtle crevice dampness & moss patina in darker mortar joints
                float lum = dot(weatheredAlbedo, half3(0.299, 0.587, 0.114));
                float creviceMask = 1.0 - smoothstep(0.06, 0.18, lum);
                float dampPatch = smoothstep(0.45, 0.82, n12 * 0.65 + n23 * 0.35);
                weatheredAlbedo = lerp(weatheredAlbedo, weatheredAlbedo * half3(0.76, 0.84, 0.72), creviceMask * dampPatch * 0.45);
                albedo = lerp(albedo, weatheredAlbedo, _WeatheringStrength);

                // Traffic wear paths modulate specular smoothness across plazas
                float wear = CobbleNoise(wp * 0.062 + float2(41.2, 13.8));
                float roughness = saturate(roughSample * (1.0 - _Smoothness * 0.5) + (wear - 0.5) * 0.14 * _WeatheringStrength);
                float smoothness = saturate(1.0 - roughness);

                // Rain wetness support: porous stone darkening + puddle sheen in mortar crevices
                float puddleNoise = CobbleNoise(wp * 0.14 + float2(7.7, 23.4));
                float puddleMask = smoothstep(0.42, 0.78, puddleNoise * 0.65 + creviceMask * 0.55) * _Wetness;
                albedo *= lerp(1.0, 0.58, _Wetness * (0.65 + 0.35 * puddleMask));
                smoothness = lerp(smoothness, lerp(0.78, 0.94, puddleMask), _Wetness);

                // Tangent-space normal (flattened in standing rainwater puddles)
                float normalScale = _BumpScale * (1.0 - puddleMask * 0.78);
                float3 nTS = UnpackNormalScale(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, IN.uv), normalScale);
                float3 bitangentWS = cross(IN.normalWS, IN.tangentWS.xyz) * IN.tangentWS.w;
                float3x3 tbn = float3x3(IN.tangentWS.xyz, bitangentWS, IN.normalWS);
                float3 normalWS = normalize(mul(nTS, tbn));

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
                surfaceData.metallic = _Metallic;
                surfaceData.smoothness = smoothness;
                surfaceData.occlusion = 1.0h;
                surfaceData.alpha = 1.0h;

                half4 col = UniversalFragmentPBR(inputData, surfaceData);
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
