// The 3D part of get.port0.org. The P is a gate: scrolling flies the camera through it, past one little scene per game, to the key.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { scenes } from "./toys.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export function start(canvas, { still, onReady }) {
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
	renderer.toneMapping = THREE.NeutralToneMapping;
	const BLACK = new THREE.Color("#08080a");
	const scene = new THREE.Scene();
	scene.background = BLACK;
	scene.fog = new THREE.Fog(BLACK, 11, 34);
	const camera = new THREE.PerspectiveCamera(40, 1, 0.04, 90);
	const pmrem = new THREE.PMREMGenerator(renderer);
	scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
	scene.environmentIntensity = 0;

	const metal = new THREE.MeshStandardMaterial({ color: "#f2f2f4", metalness: 0.95, roughness: 0.19 });
	const paint = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.05, ...more });
	const mesh = (geometry, material, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); return m; };
	const box = (w, h, d, r = 0.06) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
	const group = (...kids) => { const g = new THREE.Group(); g.add(...kids); return g; };

	/* ---- the P, from the same two strokes as the logo ---- */
	const at = (x, y) => new THREE.Vector3((x - 33.85) / 10, (33 - y) / 10, 0);
	const line = (...p) => new THREE.LineCurve3(at(...p[0]), at(...p[1]));
	const bend = (...p) => new THREE.CubicBezierCurve3(...p.map(q => at(...q)));
	function stroke(...parts) {
		const path = new THREE.CurvePath();
		parts.forEach(part => path.add(part));
		const g = group(new THREE.Mesh(new THREE.TubeGeometry(path, 84, 0.325, 20), metal));
		for (const end of [path.getPointAt(0), path.getPointAt(1)]) { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.325, 20, 12), metal); cap.position.copy(end); g.add(cap); }
		return g;
	}
	const mark = group(
		stroke(line([19, 16], [34.5, 16]), bend([34.5, 16], [43.2, 16], [49, 21.8], [49, 30.2]), bend([49, 30.2], [49, 38.6], [43.2, 44.4], [34.5, 44.4]), line([34.5, 44.4], [30, 44.4])),
		stroke(line([19, 50], [19, 36.5]), bend([19, 36.5], [19, 30.2], [23.2, 26.8], [29.8, 26.8]), line([29.8, 26.8], [34.5, 26.8])),
	);
	scene.add(mark);
	const GAP = new THREE.Vector3(0.79, 0.3, 0); // the open middle of the P, where the camera goes through

	/* ---- light ---- */
	const front = new THREE.DirectionalLight("#ffffff", 0); front.position.set(-4, 6, 8);
	const sweep = new THREE.DirectionalLight("#ffffff", 0);
	// only three lights, all far away ones: lamps close by cost too much on slow PCs. The glow comes from behind, in the color of the game
	const glow = new THREE.DirectionalLight("#ffffff", 0); glow.position.set(4, 2.6, -5);
	scene.add(front, sweep, glow);

	/* ---- the tunnel: thin frames, with a pulse of light running away through them ---- */
	const FIRST = -5, STEP = 3.4, FRAMES = 27, frames = [];
	const W = 15, H = 8.6, T = 0.035, R = 1.1;
	const round = (shape, w, h, r) => { shape.moveTo(-w / 2 + r, -h / 2); shape.lineTo(w / 2 - r, -h / 2); shape.absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0); shape.lineTo(w / 2, h / 2 - r); shape.absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2); shape.lineTo(-w / 2 + r, h / 2); shape.absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI); shape.lineTo(-w / 2, -h / 2 + r); shape.absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5); };
	const ringShape = new THREE.Shape(), hole = new THREE.Path();
	round(ringShape, W, H, R); round(hole, W - T * 2, H - T * 2, R - T); ringShape.holes.push(hole);
	const ringGeometry = new THREE.ShapeGeometry(ringShape, 10);
	const tunnel = new THREE.InstancedMesh(ringGeometry, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }), FRAMES), spot = new THREE.Object3D(), light = new THREE.Color(); // all frames in one go
	tunnel.frustumCulled = false; scene.add(tunnel); for (let i = 0; i < FRAMES; i++) { tunnel.setColorAt(i, light.setScalar(0)); frames.push(FIRST - i * STEP); }

	/* ---- dust ---- */
	const spots = new Float32Array(520 * 3);
	for (let i = 0; i < 520; i++) spots.set([(Math.random() - 0.5) * 15, (Math.random() - 0.5) * 8.4, 9 - Math.random() * 100], i * 3);
	const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(spots, 3)), new THREE.PointsMaterial({ color: "#ffffff", size: 0.028, transparent: true, opacity: 0.5, depthWrite: false }));
	scene.add(dust);

	/* ---- one scene per game (toys.js), and the key at the end ---- */
	function keyPiece() {
		const g = new THREE.Group();
		g.add(new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.2, 16, 44), metal), mesh(new THREE.CylinderGeometry(0.19, 0.19, 2.3, 28), metal, 0, -1.85, 0), mesh(box(0.56, 0.26, 0.24, 0.06), metal, 0.34, -2.68, 0), mesh(box(0.42, 0.26, 0.24, 0.06), metal, 0.28, -2.18, 0), mesh(new THREE.SphereGeometry(0.19, 24, 16), metal, 0, -3, 0));
		const inner = new THREE.Group(); inner.add(g); g.position.y = 1.15; inner.rotation.z = -0.5; inner.scale.setScalar(0.92);
		let spin = 0;
		return { g: inner, tick: (t, dt) => { spin += dt * (0.5 + cheer * 7); g.rotation.y = spin; inner.position.y = Math.sin(t * 0.9) * 0.09; } };
	}
	const GAP_Z = 15, FIRST_STOP = -15;
	const empty = () => ({ g: new THREE.Group(), tick() {} }), made = [[empty(), "#ff7a4a"], [empty(), "#7fa8ff"], [empty(), "#ffb92e"], [empty(), "#4dffc3"], [empty(), "#a06bff"], [keyPiece(), "#ffffff"]];
	const stops = made.map(([piece, color], i) => {
		const z = FIRST_STOP - i * GAP_Z, holder = group(piece.g);
		holder.position.z = z; scene.add(holder);
		return { ...piece, holder, z, color: new THREE.Color(color) };
	});

	scenes("./models.bin").then(list => { list.forEach((made, i) => { stops[i].holder.add(made.g); stops[i].tick = made.tick; }); renderer.compile(scene, camera); run(); }, why => console.warn("the models didn't load:", why)); // the P is already there while these arrive

	/* ---- size and the way of the camera ---- */
	const BACK = 8.2, spotsAt = []; let wide = true, path, looks, side = 2.25, quality = 1, slow = 0, count = 0;
	function size() {
		const w = canvas.clientWidth, h = canvas.clientHeight;
		if (!w || !h) return;
		renderer.setPixelRatio(Math.min(devicePixelRatio || 1, w < 700 ? 1.5 : 1.75) * quality);
		renderer.setSize(w, h, false);
		camera.aspect = w / h; wide = w / h > 1.05;
		camera.fov = wide ? 40 : 54; camera.updateProjectionMatrix();
		side = wide ? Math.min(2.5, 1.15 + camera.aspect * 0.72) : 0;
		const lift = wide ? 0 : 1.75;
		mark.position.set(wide ? side + 0.15 : 0, wide ? 0.05 : 2.35, 0); mark.scale.setScalar(wide ? 1 : 0.74);
		frames.forEach((z, i) => { spot.position.z = z; spot.scale.x = wide ? 1 : 0.5; spot.updateMatrix(); tunnel.setMatrixAt(i, spot.matrix); }); tunnel.instanceMatrix.needsUpdate = true;
		stops.forEach((s, i) => { s.holder.position.x = side; s.holder.position.y = lift; s.holder.rotation.x = wide || i === 5 ? 0 : 0.34; s.holder.scale.setScalar(wide ? 1 : 0.78); if (!wide && i === 5) s.holder.scale.setScalar(0.5); });
		const gate = GAP.clone().multiplyScalar(mark.scale.x).add(mark.position);
		const p = [[0, 0, wide ? 11 : 12.5], [gate.x, gate.y, 2.4], [gate.x, gate.y, -1.2]], l = [[0, 0, 0], [gate.x, gate.y, -6], [gate.x * 0.4, gate.y * 0.4, -12]];
		stops.forEach(s => { p.push([0, 0, s.z + BACK]); l.push([0, 0, s.z]); });
		path = new THREE.CatmullRomCurve3(p.map(a => new THREE.Vector3(...a)), false, "centripetal"); looks = new THREE.CatmullRomCurve3(l.map(a => new THREE.Vector3(...a)), false, "centripetal");
		spotsAt.length = 0; spotsAt.push(0, 3, 4, 5, 6, 7, 8); // which point of the path belongs to which part of the page
	}
	new ResizeObserver(size).observe(canvas); size();

	let goal = 0, now = 0, cheer = 0, cheerGoal = 0, mouseX = 0, mouseY = 0, mx = 0, my = 0, born = null, last = 0, awake = true, seen = false;
	addEventListener("pointermove", e => { mouseX = e.clientX / innerWidth - 0.5; mouseY = e.clientY / innerHeight - 0.5; }, { passive: true });
	const P = new THREE.Vector3(), L = new THREE.Vector3(), GREEN = new THREE.Color("#57e0b0"), WHITE = new THREE.Color("#ffffff");
	const ease = x => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
	function draw(ms) {
		const t = ms / 1000, dt = Math.min(0.05, t - last || 0.016); last = t;
		if (born === null) born = t;
		const age = still() ? 9 : t - born, time = still() ? 2.2 : t;
		now += (goal - now) * (still() ? 1 : 1 - Math.exp(-dt * 5.5));
		cheer += (cheerGoal - cheer) * (1 - Math.exp(-dt * 2.2)); cheerGoal *= Math.exp(-dt * 0.7);
		mx += (mouseX - mx) * 0.05; my += (mouseY - my) * 0.05;
		const i = Math.min(5, Math.floor(now)), u = (spotsAt[i] + (spotsAt[i + 1] - spotsAt[i]) * (now - i)) / 8;
		path.getPoint(Math.min(1, u), P); looks.getPoint(Math.min(1, u), L);
		const loose = Math.min(1, Math.abs(P.z) / 5); // no swaying while squeezing through the P
		camera.position.set(P.x + (still() ? 0 : mx * 0.7 * loose), P.y - (still() ? 0 : my * 0.45 * loose), P.z);
		camera.lookAt(L);
		// opening: dark, one light travels along the P, then the room comes up
		const open = ease((age - 0.9) / 2.2);
		sweep.position.set(-9 + 20 * ease(age / 2.6), 2, 3); sweep.intensity = 4.5 * Math.sin(Math.min(1, age / 2.6) * Math.PI) + 0.35 * open;
		const gate = Math.min(1, Math.max(0, (P.z + 4) / 6)); // the P stands in brighter light than the games behind it
		front.intensity = (1.9 - gate * 0.3) * open; scene.environmentIntensity = (0.42 + gate * 0.25) * open;
		mark.rotation.y = (still() ? -0.22 : -0.3 + Math.sin(time * 0.45) * 0.2 + mx * 0.35) * Math.min(1, Math.max(0, (P.z - 3) / 6));
		mark.visible = P.z > -2;
		for (let k = 0; k < FRAMES; k++) {
			const wave = (time * 0.42 + 0.35) % 1.35 * FRAMES, d = wave - k, pulse = d > 0 ? Math.exp(-d * 0.55) : 0;
			tunnel.setColorAt(k, light.setScalar(((0.1 + pulse * 0.75) * open * (P.z < frames[k] + 0.6 ? 0 : 1)) ** 1.9 * (wide ? 1 : 0.22)));
		}
		tunnel.instanceColor.needsUpdate = true;
		dust.position.y = Math.sin(time * 0.12) * 0.3;
		stops.forEach((s, k) => { const ahead = camera.position.z - s.z, near = ahead > -3 && ahead < (quality > 0.72 ? 24 : 20); /* a slow PC only draws the scene you're at */ s.holder.visible = near; if (near) s.tick(time + k * 1.3, still() ? 0 : dt, { x: mx * 2, y: my * 2 }); });
		const next = Math.min(5, Math.max(0, Math.ceil(now - 0.5) - 1)), part = now - 1; // light the scene you're at and the one you're heading for
		const s5 = stops[next], off = Math.abs(part - next); // it jumps to the next scene halfway, when it's dark anyway
		glow.intensity = 3.4 * Math.max(0, 1 - off * 2); glow.color.copy(s5.color);
		if (next === 5) { glow.color.lerpColors(WHITE, GREEN, Math.min(1, cheer * 1.6 + (unlocked ? 1 : 0))); glow.intensity *= 0.75 + cheer * 1.8; }
		renderer.render(scene, camera);
		if (!still() && dt < 0.05 + 1e-9 && age > 1) { // too slow for this PC? a little less sharp, until it runs smoothly
			slow += dt; if (++count === 40) { if (slow / 40 > 1 / 46 && quality > 0.66) { quality *= 0.84; size(); } slow = count = 0; }
		}
		if (!seen) { seen = true; onReady?.(); }
	}
	let unlocked = false, frame = 0;
	const loop = ms => { frame = 0; draw(ms); if (awake && !still()) run(); };
	const run = () => { frame ||= requestAnimationFrame(loop); };
	document.addEventListener("visibilitychange", () => { awake = !document.hidden; if (awake) run(); });
	run();
	return {
		go(x) { goal = Math.min(6, Math.max(0, x)); run(); },
		cheer() { cheerGoal = 1; run(); },
		unlock(v) { unlocked = v; run(); },
		test(x) { goal = now = x; born = -99; last = performance.now() / 1000; draw(performance.now()); return [camera.position.z, renderer.info.render.calls, renderer.info.render.triangles]; },
		get quality() { return quality; },
		resize() { size(); run(); },
	};
}
