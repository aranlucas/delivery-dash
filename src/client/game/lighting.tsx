import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";
import { DepthTexture, Vector2 } from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

interface CityLightingProps {
  ambientOcclusion: boolean;
}

/** Ground the tyres, street furniture and awnings in the same light as the road. */
export function CityLighting({ ambientOcclusion }: CityLightingProps) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const dpr = useThree((state) => state.viewport.dpr);
  const composer = useRef<EffectComposer | null>(null);

  useLayoutEffect(() => {
    if (!gl.extensions.has("EXT_color_buffer_float")) {
      return;
    }

    const pipeline = new EffectComposer(gl);
    pipeline.readBuffer.samples = Math.min(4, gl.capabilities.maxSamples);
    const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.15, 0.24, 1.3);
    pipeline.addPass(new RenderPass(scene, camera));
    let occlusion: GTAOPass | undefined;

    if (ambientOcclusion) {
      // GTAO reconstructs normals from the main depth buffer. A second geometry
      // pass would render the entire city twice.
      const depthTexture = new DepthTexture(1, 1);
      pipeline.readBuffer.depthTexture = depthTexture;
      occlusion = new GTAOPass(scene, camera, 1, 1, { depthTexture });
      occlusion.updateGtaoMaterial({ radius: 1.25, thickness: 0.48, samples: 12 });
      occlusion.updatePdMaterial({ radius: 5, samples: 8 });
      occlusion.blendIntensity = 0.74;
      pipeline.addPass(occlusion);
    }

    pipeline.addPass(bloom);
    const output = new OutputPass();
    // Swaps must stay even so every frame draws the scene into the multisampled buffer.
    // GTAO and Output each swap once; without GTAO, Output must not swap either.
    output.needsSwap = ambientOcclusion;
    pipeline.addPass(output);
    composer.current = pipeline;
    const { info } = pipeline.renderer;
    const autoReset = info.autoReset;
    info.autoReset = false;

    return () => {
      info.autoReset = autoReset;
      composer.current = null;

      for (const pass of pipeline.passes) {
        pass.dispose();
      }

      occlusion?.gtaoMaterial.dispose();
      occlusion?.blendMaterial.dispose();
      bloom.materialHighPassFilter.dispose();
      pipeline.dispose();
    };
  }, [camera, gl, scene, ambientOcclusion]);

  useLayoutEffect(() => {
    composer.current?.setPixelRatio(dpr);
    composer.current?.setSize(size.width, size.height);
  }, [camera, gl, scene, ambientOcclusion, dpr, size.width, size.height]);

  useFrame((_, delta) => {
    if (composer.current) {
      gl.info.reset();
      composer.current.render(delta);
    } else {
      gl.render(scene, camera);
    }
  }, 1);

  return null;
}
