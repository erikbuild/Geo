#include <metal_stdlib>
using namespace metal;

// Sample the illuminated equirectangular map at the inverse Gall–Peters latitude.
[[ stitchable ]] float2 gallPeters(float2 xy, float height) {
    float latitude = asin(clamp(1.f - 2.f * xy.y / height, -1.f, 1.f));
    return float2(xy.x, height * (0.5f - latitude / M_PI_F));
}

// Both NASA composites are equirectangular. Blend by solar elevation using
// the same twilight curve as the canvas clock, in a single GPU pass.
[[ stitchable ]] half4 twilight(float2 xy, half4 day, texture2d<half> night, float2 size, float2 sun, float line) {
    constexpr sampler filter(coord::normalized, address::clamp_to_edge, filter::linear);
    float2 uv = xy / size;
    float lat = (0.5f - uv.y) * M_PI_F;
    float lon = (uv.x * 2.f - 1.f) * M_PI_F;
    float altitude = asin(clamp(sin(lat) * sin(sun.y) + cos(lat) * cos(sun.y) * cos(lon - sun.x), -1.f, 1.f)) * (180.f / M_PI_F);
    float f = smoothstep(-13.f, 13.f, altitude);
    half3 rgb = mix(night.sample(filter, uv).rgb, day.rgb, half(f));
    rgb = mix(rgb,half3(0.22h,0.61h,1.h), half(.29f*exp(-powr(abs((altitude+5.f)/5.5f),2.f))));
    rgb = mix(rgb,half3(1.h,.61h,.13h), half(.36f*exp(-powr(abs((altitude-.7f)/2.4f),2.f))));
    float delta = abs(altitude)/max(fwidth(altitude),0.001f);
    rgb = mix(rgb, half3(1.h,.89h,.60h), half(line*(1.f-smoothstep(.3f,1.6f,delta))));
    return half4(rgb,1.h);
}
