import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EDITORIAL_WEDDING_PHOTOS } from '../types/platform';

interface ThreeHeroStageProps {
  primaryColor?: string;
  champagneColor?: string;
  lavenderColor?: string;
}

interface FloatingFrameItem {
  group: THREE.Group;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
  floatSpeed: number;
  floatAmp: number;
  phase: number;
}

const _camTargetPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _dummyMatrix = new THREE.Matrix4();
const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function ThreeHeroStage({
  primaryColor = '#0D1526',
  champagneColor = '#C9A97E',
  lavenderColor = '#7C6BA6',
}: ThreeHeroStageProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const colorsRef = useRef({ primaryColor, champagneColor, lavenderColor });

  useEffect(() => {
    colorsRef.current = { primaryColor, champagneColor, lavenderColor };
  }, [primaryColor, champagneColor, lavenderColor]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isMobile = window.innerWidth < 768;
    const isSoftwareGl = detectSoftwareWebGL();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || 680;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F7F4EF');
    scene.fog = new THREE.FogExp2('#F7F4EF', 0.036);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 80);
    camera.position.set(0, 0.25, isMobile ? 11.4 : 9.4);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl && !isMobile;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // Studio environment reflections for metallic champagne bevel frames
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    // Warm/cool studio lighting rig
    const hemiLight = new THREE.HemisphereLight('#F3EEF9', '#D8C7AE', 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF6E8', 2.0);
    keyLight.position.set(6, 8, 7);
    keyLight.castShadow = !isSoftwareGl && !isMobile;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(colorsRef.current.lavenderColor, 0.9);
    rimLight.position.set(-7, 3, -5);
    scene.add(rimLight);

    // Shared materials (composite 4-part framed wedding print geometry)
    const goldFrameMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorsRef.current.champagneColor),
      metalness: 0.86,
      roughness: 0.22,
    });
    const archivalMatBoard = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#FCFBF8'),
      metalness: 0.02,
      roughness: 0.86,
    });
    const backingMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorsRef.current.primaryColor),
      metalness: 0.08,
      roughness: 0.72,
    });

    const textureLoader = new THREE.TextureLoader();
    const disposables: Array<{ dispose: () => void }> = [goldFrameMat, archivalMatBoard, backingMat, envTarget];
    const frames: FloatingFrameItem[] = [];

    // Curated spatial gallery arc — positioned around center-right on desktop so headline remains crisp and legible
    const layouts = isMobile
      ? [
          { x: -1.7, y: 1.55, z: -1.2, rx: 0.04, ry: 0.24, rz: -0.04, scale: 0.82 },
          { x: 1.85, y: 1.15, z: -0.6, rx: -0.04, ry: -0.26, rz: 0.03, scale: 0.86 },
          { x: -1.5, y: -1.45, z: -0.4, rx: 0.05, ry: 0.22, rz: 0.03, scale: 0.78 },
          { x: 1.75, y: -1.5, z: -1.1, rx: -0.03, ry: -0.22, rz: -0.03, scale: 0.82 },
          { x: 0.0, y: 2.6, z: -3.2, rx: 0.06, ry: 0.0, rz: 0.01, scale: 0.72 },
          { x: 0.1, y: -2.6, z: -2.8, rx: -0.05, ry: 0.05, rz: -0.02, scale: 0.72 },
        ]
      : [
          { x: 2.35, y: 0.65, z: 0.8, rx: 0.02, ry: -0.32, rz: -0.02, scale: 1.08 },
          { x: 4.55, y: -0.45, z: -1.35, rx: -0.04, ry: -0.44, rz: 0.03, scale: 1.02 },
          { x: 0.35, y: -1.65, z: -0.7, rx: 0.06, ry: -0.14, rz: -0.03, scale: 0.86 },
          { x: 3.7, y: 2.1, z: -2.15, rx: 0.07, ry: -0.3, rz: 0.02, scale: 0.94 },
          { x: -3.95, y: 1.45, z: -2.2, rx: 0.04, ry: 0.34, rz: -0.04, scale: 0.88 },
          { x: -3.6, y: -1.65, z: -1.85, rx: -0.05, ry: 0.28, rz: 0.03, scale: 0.82 },
        ];

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    EDITORIAL_WEDDING_PHOTOS.forEach((asset, idx) => {
      const cfg = layouts[idx % layouts.length];
      const isPortrait = asset.aspect === 'portrait';
      const photoW = isPortrait ? 1.55 : 2.05;
      const photoH = isPortrait ? 2.05 : 1.52;
      const matPad = 0.15;
      const bezelThick = 0.055;
      const depth = 0.07;

      const group = new THREE.Group();

      // Part 1: Brushed Champagne Metallic Outer Frame (beveled extrusion border via 4 frame bars)
      const outerW = photoW + matPad * 2 + bezelThick * 2;
      const outerH = photoH + matPad * 2 + bezelThick * 2;

      const topBarGeo = new THREE.BoxGeometry(outerW, bezelThick, depth);
      const sideBarGeo = new THREE.BoxGeometry(bezelThick, outerH - bezelThick * 2, depth);
      const topBar = new THREE.Mesh(topBarGeo, goldFrameMat);
      topBar.position.set(0, outerH / 2 - bezelThick / 2, 0);
      const botBar = new THREE.Mesh(topBarGeo, goldFrameMat);
      botBar.position.set(0, -(outerH / 2 - bezelThick / 2), 0);
      const leftBar = new THREE.Mesh(sideBarGeo, goldFrameMat);
      leftBar.position.set(-(outerW / 2 - bezelThick / 2), 0, 0);
      const rightBar = new THREE.Mesh(sideBarGeo, goldFrameMat);
      rightBar.position.set(outerW / 2 - bezelThick / 2, 0, 0);
      group.add(topBar, botBar, leftBar, rightBar);

      // Part 2: Archival Porcelain Mat Board
      const matGeo = new THREE.BoxGeometry(photoW + matPad * 2, photoH + matPad * 2, depth * 0.45);
      const matMesh = new THREE.Mesh(matGeo, archivalMatBoard);
      matMesh.position.set(0, 0, -0.004);
      group.add(matMesh);

      // Part 3: High-Resolution Photograph Surface
      const photoGeo = new THREE.PlaneGeometry(photoW, photoH);
      const photoMat = new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        roughness: 0.36,
        metalness: 0.02,
      });
      textureLoader.load(asset.src, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAnisotropy;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        photoMat.map = tex;
        photoMat.needsUpdate = true;
        disposables.push(tex);
      });
      const photoMesh = new THREE.Mesh(photoGeo, photoMat);
      photoMesh.position.set(0, 0, depth * 0.24);
      group.add(photoMesh);

      // Part 4: Dark Navy Archival Backing Plate
      const backGeo = new THREE.BoxGeometry(outerW - 0.04, outerH - 0.04, 0.02);
      const backMesh = new THREE.Mesh(backGeo, backingMat);
      backMesh.position.set(0, 0, -depth * 0.36);
      group.add(backMesh);

      group.position.set(cfg.x, cfg.y, cfg.z);
      group.rotation.set(cfg.rx, cfg.ry, cfg.rz);
      group.scale.setScalar(cfg.scale);
      scene.add(group);

      disposables.push(topBarGeo, sideBarGeo, matGeo, photoGeo, photoMat, backGeo);
      frames.push({
        group,
        basePos: new THREE.Vector3(cfg.x, cfg.y, cfg.z),
        baseRot: new THREE.Euler(cfg.rx, cfg.ry, cfg.rz),
        floatSpeed: 0.48 + idx * 0.07,
        floatAmp: isMobile ? 0.08 : 0.14 + (idx % 3) * 0.03,
        phase: idx * 1.15,
      });
    });

    // Subtle floating champagne & lavender light motes via InstancedMesh
    const particleCount = isMobile ? 32 : 68;
    const moteGeo = new THREE.SphereGeometry(0.028, 8, 8);
    const moteMat = new THREE.MeshStandardMaterial({
      color: '#D7C1A0',
      roughness: 0.25,
      metalness: 0.7,
      transparent: true,
      opacity: 0.55,
    });
    const motes = new THREE.InstancedMesh(moteGeo, moteMat, particleCount);
    const moteSeeds: Array<{ x: number; y: number; z: number; speed: number; phase: number; s: number }> = [];
    const paletteTint = [new THREE.Color('#C9A97E'), new THREE.Color('#9D8EC4'), new THREE.Color('#E8DCC8')];
    for (let i = 0; i < particleCount; i++) {
      const seed = {
        x: (Math.random() - 0.5) * 14,
        y: (Math.random() - 0.5) * 8,
        z: -4.5 + Math.random() * 6.5,
        speed: 0.25 + Math.random() * 0.4,
        phase: Math.random() * Math.PI * 2,
        s: 0.55 + Math.random() * 0.9,
      };
      moteSeeds.push(seed);
      _dummyPos.set(seed.x, seed.y, seed.z);
      _dummyScale.setScalar(seed.s);
      _dummyMatrix.compose(_dummyPos, _dummyQuat, _dummyScale);
      motes.setMatrixAt(i, _dummyMatrix);
      motes.setColorAt(i, paletteTint[i % paletteTint.length]);
    }
    motes.instanceMatrix.needsUpdate = true;
    if (motes.instanceColor) motes.instanceColor.needsUpdate = true;
    motes.computeBoundingSphere();
    motes.frustumCulled = false;
    scene.add(motes);
    disposables.push(moteGeo, moteMat);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pointer & Scroll smooth camera choreography
    const pointer = { x: 0, y: 0 };
    let scrollFactor = 0;

    const onPointerMove = (e: PointerEvent) => {
      if (isMobile) return;
      pointer.x = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };

    const onScroll = () => {
      scrollFactor = Math.min(1, window.scrollY / Math.max(400, window.innerHeight * 0.9));
    };

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || 680;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 8);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 8);
    }

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(0.05, clock.getDelta());
      const elapsed = clock.getElapsedTime();
      const motionScale = prefersReducedMotion ? 0 : 1;

      // Update floating wedding photo frames smoothly
      for (let i = 0; i < frames.length; i++) {
        const item = frames[i];
        const t = elapsed * item.floatSpeed + item.phase;
        item.group.position.y = item.basePos.y + Math.sin(t) * item.floatAmp * motionScale;
        item.group.position.x = item.basePos.x + Math.cos(t * 0.7) * (item.floatAmp * 0.45) * motionScale;
        item.group.rotation.y = item.baseRot.y + Math.sin(t * 0.65) * 0.085 * motionScale;
        item.group.rotation.x = item.baseRot.x + Math.cos(t * 0.5) * 0.035 * motionScale;
      }

      // Gentle drift of ambient light motes
      if (motionScale > 0) {
        for (let i = 0; i < particleCount; i++) {
          const s = moteSeeds[i];
          _dummyPos.set(
            s.x + Math.cos(elapsed * s.speed + s.phase) * 0.16,
            s.y + Math.sin(elapsed * s.speed + s.phase) * 0.24,
            s.z
          );
          _dummyScale.setScalar(s.s);
          _dummyMatrix.compose(_dummyPos, _dummyQuat, _dummyScale);
          motes.setMatrixAt(i, _dummyMatrix);
        }
        motes.instanceMatrix.needsUpdate = true;
      }

      // Smooth damped cinematic camera glide responding to pointer & scroll
      const baseZ = isMobile ? 11.4 : 9.4;
      _camTargetPos.set(
        pointer.x * 0.75 * motionScale,
        0.25 - pointer.y * 0.45 * motionScale - scrollFactor * 1.15 * motionScale,
        baseZ - scrollFactor * 1.4 * motionScale
      );
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 3.2, delta);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 3.2, delta);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 3.2, delta);

      _lookTarget.set(isMobile ? 0 : 0.85, -scrollFactor * 0.4, -0.5);
      camera.lookAt(_lookTarget);

      renderer.render(scene, camera);

      if (prefersReducedMotion) return;
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="absolute inset-0 w-full h-full pointer-events-none select-none overflow-hidden"
      aria-hidden="true"
    />
  );
}
