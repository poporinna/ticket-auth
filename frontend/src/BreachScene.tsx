import { useEffect, useRef } from "react";

// Bespoke hero scene: a wireframe icosahedron "perimeter" wrapped in a points
// field that slowly rotates and periodically "breaches" - a jitter + scale
// pulse, as if an intrusion ripples through the shell. Hand-built geometry,
// no model file, no preset. Lazy three + gsap, disposed on unmount, and it
// stays a static frame when the visitor prefers reduced motion.
export function BreachScene() {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let cleanup: (() => void) | null = null;

    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    (async () => {
      const THREE = await import("three");
      const gsapMod = await import("gsap");
      if (disposed || !hostRef.current) return;
      const gsap = gsapMod.gsap || (gsapMod as any).default;

      const width = host.clientWidth || host.offsetWidth || 600;
      const height = host.clientHeight || 460;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 100);
      camera.position.set(0, 0, 9);

      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      const canvas = renderer.domElement;
      canvas.style.position = "absolute";
      canvas.style.inset = "0";
      canvas.style.zIndex = "0";
      canvas.style.pointerEvents = "none";
      host.appendChild(canvas);

      // perimeter shell
      const shellGeo = new THREE.IcosahedronGeometry(3.1, 1);
      const shellMat = new THREE.MeshBasicMaterial({
        color: 0xff4d3d,
        wireframe: true,
        transparent: true,
        opacity: 0.55,
      });
      const shell = new THREE.Mesh(shellGeo, shellMat);
      scene.add(shell);

      // inner core
      const coreGeo = new THREE.IcosahedronGeometry(1.5, 0);
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xffb031,
        wireframe: true,
        transparent: true,
        opacity: 0.85,
      });
      const core = new THREE.Mesh(coreGeo, coreMat);
      scene.add(core);

      // surrounding points field
      const count = reduce ? 220 : 520;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const r = 3.6 + Math.random() * 2.8;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        positions[i * 3 + 2] = r * Math.cos(phi);
      }
      const ptsGeo = new THREE.BufferGeometry();
      ptsGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const ptsMat = new THREE.PointsMaterial({
        color: 0xff7a4d,
        size: 0.045,
        transparent: true,
        opacity: 0.75,
      });
      const points = new THREE.Points(ptsGeo, ptsMat);
      scene.add(points);

      const group = new THREE.Group();
      group.add(shell, core, points);
      scene.add(group);

      let raf = 0;
      const mouse = { x: 0, y: 0 };
      const onMove = (e: MouseEvent) => {
        const rect = host.getBoundingClientRect();
        mouse.x = ((e.clientX - rect.left) / rect.width - 0.5) * 0.6;
        mouse.y = ((e.clientY - rect.top) / rect.height - 0.5) * 0.6;
      };

      if (reduce) {
        group.rotation.set(0.4, 0.6, 0);
        renderer.render(scene, camera);
      } else {
        window.addEventListener("mousemove", onMove);

        gsap.to(group.rotation, {
          y: Math.PI * 2,
          duration: 38,
          repeat: -1,
          ease: "none",
        });
        gsap.to(shell.rotation, {
          x: Math.PI * 2,
          duration: 60,
          repeat: -1,
          ease: "none",
        });

        // periodic breach pulse
        const breach = () => {
          if (disposed) return;
          gsap.fromTo(
            shellMat,
            { opacity: 0.9 },
            { opacity: 0.4, duration: 1.4, ease: "power2.out" }
          );
          gsap.fromTo(
            core.scale,
            { x: 1.28, y: 1.28, z: 1.28 },
            { x: 1, y: 1, z: 1, duration: 1.2, ease: "elastic.out(1, 0.4)" }
          );
          gsap.fromTo(
            ptsMat,
            { size: 0.11 },
            { size: 0.045, duration: 1.6, ease: "power3.out" }
          );
        };
        const breachTimer = window.setInterval(breach, 4200);

        const render = () => {
          group.rotation.x += (mouse.y - group.rotation.x * 0.04) * 0.02;
          group.position.x += (mouse.x * 0.8 - group.position.x) * 0.04;
          points.rotation.y -= 0.0008;
          renderer.render(scene, camera);
          raf = requestAnimationFrame(render);
        };
        render();

        cleanup = () => {
          window.clearInterval(breachTimer);
          window.removeEventListener("mousemove", onMove);
        };
      }

      const onResize = () => {
        const w = host.clientWidth || width;
        const h = host.clientHeight || height;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      window.addEventListener("resize", onResize);
      const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
      if (ro) ro.observe(host);
      onResize();

      const baseCleanup = cleanup;
      cleanup = () => {
        if (baseCleanup) baseCleanup();
        window.removeEventListener("resize", onResize);
        if (ro) ro.disconnect();
        cancelAnimationFrame(raf);
        gsap.killTweensOf(group.rotation);
        gsap.killTweensOf(shell.rotation);
        shellGeo.dispose();
        shellMat.dispose();
        coreGeo.dispose();
        coreMat.dispose();
        ptsGeo.dispose();
        ptsMat.dispose();
        renderer.dispose();
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      };
    })();

    return () => {
      disposed = true;
      if (cleanup) cleanup();
    };
  }, []);

  return <div className="scene" ref={hostRef} aria-hidden />;
}
