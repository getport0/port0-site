// Loads the sculpted models and brings them to life.
import * as THREE from "three";

// one look for everything: soft vinyl. How shiny a spot is comes with its color, in the fourth number
export function vinyl(more = {}) {
	const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, ...more });
	m.onBeforeCompile = s => {
		s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float shine; varying float vShine;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvShine = shine;");
		s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vShine;").replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(0.72, 0.1, vShine);")
			.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nfloat edge = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.0); totalEmissiveRadiance += diffuseColor.rgb * edge * 0.42;"); // light creeping around the edges, like soft plastic
	};
	return m;
}
export async function load(url) {
	const data = await (await fetch(url)).arrayBuffer(), size = new DataView(data).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size))), from = 4 + size, out = {};
	for (const [name, h] of Object.entries(head)) {
		const g = new THREE.BufferGeometry(), pos = new Float32Array(h.v * 3), raw = new Int16Array(data, from + h.pos, h.v * 3), col = new Uint16Array(data, from + h.col, h.v * 4), rgb = new Uint16Array(h.v * 3), shine = new Uint16Array(h.v);
		for (let i = 0; i < pos.length; i++) pos[i] = raw[i] / 32767 * h.size;
		for (let i = 0; i < h.v; i++) { rgb[i * 3] = col[i * 4]; rgb[i * 3 + 1] = col[i * 4 + 1]; rgb[i * 3 + 2] = col[i * 4 + 2]; shine[i] = col[i * 4 + 3]; }
		g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(data, from + h.nor, h.v * 3), 3, true));
		g.setAttribute("color", new THREE.BufferAttribute(rgb, 3, true)); g.setAttribute("shine", new THREE.BufferAttribute(shine, 1, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, from + h.tri, h.t), 1));
		if (h.bones) { g.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint8Array(data, from + h.skin, h.v * 4), 4)); g.setAttribute("skinWeight", new THREE.BufferAttribute(new Uint8Array(data, from + h.weight, h.v * 4), 4, true)); }
		g.computeBoundingSphere(); out[name] = { g, bones: h.bones };
	}
	return out;
}
const Q = new THREE.Quaternion(), V = new THREE.Vector3();
export function puppet({ g, bones }, material) { // a model with bones. aim() points a bone somewhere, seen from the model
	const list = bones.map(([name, , at]) => Object.assign(new THREE.Bone(), { name, at: new THREE.Vector3(...at) })), by = {}, turn = {}, rest = {};
	bones.forEach(([name, up, at], i) => { const b = list[i]; by[name] = b; b.position.copy(b.at); if (up >= 0) { b.position.sub(list[up].at); list[up].add(b); } turn[name] = new THREE.Quaternion(); });
	for (const [a, b] of [["armL", "foreL"], ["foreL", "handL"], ["armR", "foreR"], ["foreR", "handR"]]) if (by[a] && by[b]) rest[a] = by[b].at.clone().sub(by[a].at).normalize();
	for (const s of ["L", "R"]) if (by["hand" + s]) rest["hand" + s] = rest["fore" + s].clone();
	for (const [a, b] of [["legL", "shinL"], ["legR", "shinR"]]) if (by[a]) { rest[a] = by[b].at.clone().sub(by[a].at).normalize(); rest[b] = new THREE.Vector3(0, -1, 0); }
	const m = new THREE.SkinnedMesh(g, material); m.add(list[0]); m.bind(new THREE.Skeleton(list)); m.frustumCulled = false;
	const world = b => b.parent === m ? Q.identity() : Q.copy(turn[b.parent.name]);
	return { m, by,
		set(name, x, y = 0, z = 0) { const b = by[name]; turn[name].setFromEuler(new THREE.Euler(x, y, z)); b.quaternion.copy(world(b).invert()).multiply(turn[name]); }, // turned in the model's own space
		aim(name, x, y, z, roll = 0) { const b = by[name]; V.set(x, y, z).normalize(); turn[name].setFromUnitVectors(rest[name], V); if (roll) turn[name].premultiply(Q.setFromAxisAngle(V, roll)); b.quaternion.copy(world(b).invert()).multiply(turn[name]); },
		reach(side, to, pole, palm) { // upper and lower arm so that the wrist gets there, like a real elbow
			const a = by["arm" + side].at, b = by["fore" + side].at, c = by["hand" + side].at, l1 = a.distanceTo(b), l2 = b.distanceTo(c), way = to.clone().sub(a), d = Math.min(way.length(), (l1 + l2) * 0.999); way.normalize();
			const k = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - k * k)), out = pole.clone().addScaledVector(way, -pole.dot(way)).normalize(), elbow = way.clone().multiplyScalar(k).addScaledVector(out, h), rest_ = way.multiplyScalar(d).sub(elbow);
			this.aim("arm" + side, elbow.x, elbow.y, elbow.z); this.aim("fore" + side, rest_.x, rest_.y, rest_.z); this.aim("hand" + side, ...palm);
		},
		follow(name) { turn[name].copy(world(by[name])); by[name].quaternion.identity(); },
	};
}

/* ---- the five scenes. Each gives a group, and a tick(time, step, look) that moves it. look is where the mouse is, -1 to 1 ---- */
const mix = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, { sin, cos, PI, abs, max, min } = Math;
const spring = (k, c) => ({ x: 0, v: 0, step(to, dt) { for (let n = Math.ceil(dt / 0.012), h = dt / (n || 1), i = 0; i < n; i++) { this.v += (-(this.x - to) * k - this.v * c) * h; this.x += this.v * h; } return this.x; } });
export async function scenes(url) {
	const all = await load(url), skin = vinyl(), still = name => new THREE.Mesh(all[name].g, skin), group = (...k) => { const g = new THREE.Group(); g.add(...k); return g; };
	const at = (o, x, y, z, s = 1) => { o.position.set(x, y, z); o.scale.setScalar(s); return o; };
	// a round stage with a soft shadow, so nobody floats
	const soft = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"), g = x.createRadialGradient(64, 64, 4, 64, 64, 63); g.addColorStop(0, "rgba(0,0,0,.85)"); g.addColorStop(0.45, "rgba(0,0,0,.5)"); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
	const halo = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"), g = x.createRadialGradient(92, 40, 2, 70, 58, 62); g.addColorStop(0, "#fff"); g.addColorStop(0.4, "#666"); g.addColorStop(1, "#000"); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })(); // light falling on the stage, painted instead of computed
	const shade = (w, d, x = 0, z = 0, y = 0.006) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false })); m.position.set(x, y, z); return m; };
	const stageMat = new THREE.MeshStandardMaterial({ color: "#2b2b35", roughness: 0.55, metalness: 0.1 });
	const stage = (R, color) => { const p = [[0, 0], [R - 0.05, 0], [R - 0.015, -0.015], [R, -0.05], [R, -0.13], [R - 0.03, -0.17], [R - 0.12, -0.18]].map(q => new THREE.Vector2(...q)), ring = new THREE.Mesh(new THREE.TorusGeometry(R - 0.02, 0.014, 6, 72).rotateX(PI / 2), new THREE.MeshBasicMaterial({ color })); ring.position.y = -0.145; const shine = new THREE.Mesh(new THREE.PlaneGeometry(R * 1.9, R * 1.9).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ map: halo, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5 })); shine.position.y = 0.003; return group(new THREE.Mesh(new THREE.LatheGeometry(p.reverse(), 64), stageMat), ring, shine); };

	/* Ragdoll Beasts: one hits, the other wobbles */
	function brawl() {
		const A = puppet(all.fighterA, skin), B = puppet(all.fighterB, skin), a = group(A.m), b = group(B.m), star = new THREE.Shape(); for (let i = 0; i < 16; i++) { const r = i % 2 ? 0.17 : i % 4 ? 0.34 : 0.46, t = i / 16 * 2 * PI; i ? star.lineTo(cos(t) * r, sin(t) * r) : star.moveTo(r, 0); }
		const bang = new THREE.Mesh(new THREE.ExtrudeGeometry(star, { depth: 0.05, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }), new THREE.MeshBasicMaterial({ color: "#ffe27a" })), lean = spring(46, 3.6), nod = spring(60, 3.4), turn = spring(50, 4), flop = [spring(38, 3), spring(34, 2.8)], slide = spring(30, 7), sA = shade(1.5, 1.3), sB = shade(1.5, 1.3);
		a.rotation.y = 1.02; b.rotation.y = -1.02; const g = group(stage(2.05, "#ff6b4a"), sA, sB, a, b, bang); g.position.y = -1.3; g.rotation.y = -0.1; let was = 9;
		return { g: group(g), tick(t, dt) {
			const k = t / 1.35 % 1, s = Math.floor(t / 1.35) % 2 ? 1 : -1, S = s > 0 ? "L" : "R", O = s > 0 ? "R" : "L", wind = smooth(0.05, 0.3, k) * (1 - smooth(0.32, 0.4, k)), hit = smooth(0.33, 0.42, k) * (1 - smooth(0.5, 0.8, k)), hop = abs(sin(t * 4.65)) * 0.05 * (1 - hit);
			if (k > 0.41 && was <= 0.41) { lean.v -= 3.9; nod.v -= 9.5; turn.v += s * 8; flop[0].v += s > 0 ? 10 : 6; flop[1].v += s > 0 ? 6 : 10; slide.v += 1.5; }
			was = k;
			A.by.hips.position.set(0, 0.62 + hop - hit * 0.05, hit * 0.34 - wind * 0.12);
			A.set("hips", hit * 0.2 - wind * 0.08, -s * hit * 0.25 + s * wind * 0.2); A.set("chest", hit * 0.3 - wind * 0.1, -s * hit * 0.62 + s * wind * 0.55); A.set("head", hit * 0.12, -s * hit * 0.12, sin(t * 2.3) * 0.05);
			for (const [q, sd] of [[S, s], [O, -s]]) { const h = q === S ? hit : 0, w = q === S ? wind : 0; A.aim("arm" + q, mix(sd * (0.72 + w * 0.3), -sd * 0.18, h), mix(-0.62 + w * 0.15, 0.3, h), mix(0.3 - w * 0.75, 1, h)); A.aim("fore" + q, mix(-sd * 0.28, -sd * 0.22, h), mix(0.72 - w * 0.3, 0.3, h), mix(0.62, 1, h)); A.aim("hand" + q, mix(-sd * 0.3, -sd * 0.15, h), mix(0.55, 0.05, h), mix(0.8, 1, h)); }
			A.aim("legL", 0.16, -1, mix(0.1, s > 0 ? -0.5 : 0.35, hit)); A.aim("shinL", 0.06, -1, mix(-0.05, s > 0 ? -0.45 : 0.05, hit)); A.aim("legR", -0.16, -1, mix(0.1, s < 0 ? -0.5 : 0.35, hit)); A.aim("shinR", -0.06, -1, mix(-0.05, s < 0 ? -0.45 : 0.05, hit));
			lean.step(-0.06 + sin(t * 1.7) * 0.05, dt); nod.step(lean.x * 0.9, dt); turn.step(0, dt); slide.step(0, dt); flop[0].step(-lean.x * 1.4, dt); flop[1].step(-lean.x * 1.7 - nod.v * 0.01, dt);
			B.by.hips.position.set(sin(t * 1.3) * 0.03, 0.6 - abs(lean.x) * 0.1, lean.x * 0.34 - slide.x * 0.3);
			B.set("hips", lean.x * 0.55, turn.x * 0.12); B.set("chest", lean.x * 1.15, turn.x * 0.3, sin(t * 1.9) * 0.04); B.set("head", nod.x * 1.25, turn.x * 0.62, turn.x * 0.25);
			for (const [q, sd, f] of [["L", 1, flop[0]], ["R", -1, flop[1]]]) { B.aim("arm" + q, sd * (0.62 + abs(f.x) * 1.1), -0.75 + abs(f.x) * 1.05, f.x * 0.35 + 0.1); B.aim("fore" + q, sd * (0.35 + abs(f.x) * 0.5), -0.75 + f.x * 1.7, f.x * 0.5 + 0.22); B.aim("hand" + q, sd * 0.3, -0.7 + f.x * 2.2, f.x * 0.5 + 0.2); }
			for (const [q, sd] of [["L", 1], ["R", -1]]) { B.aim("leg" + q, sd * 0.2, -1, -lean.x * 0.75 + 0.06); B.aim("shin" + q, sd * 0.05, -1, -lean.x * 0.35 - 0.05); }
			a.position.set(-1.0, 0, 0); b.position.set(1.06, 0, 0.1); sA.position.set(-0.9 + hit * 0.25, 0.006, 0.05); sB.position.set(1.0 - lean.x * 0.3, 0.006, 0.1);
			const pop = k > 0.41 && k < 0.6 ? sin((k - 0.41) / 0.19 * PI) : 0; bang.visible = pop > 0.02; bang.position.set(0.42, 1.86, 0.62); bang.rotation.set(0, 0.1, s * 0.4 + k); bang.scale.setScalar(pop * 1.05);
		} };
	}

	/* letters for the keyboard and the tiles: one picture, every plane shows its own piece */
	function letters(count, size, color, dark) {
		const g = new THREE.PlaneGeometry(size, size), cell = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2), m = new THREE.MeshBasicMaterial({ map: letters.map, transparent: true, color, depthWrite: false });
		g.setAttribute("cell", cell); m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 cell;").replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv = (uv + cell) / vec2(6.0, 5.0);"); };
		const mesh = new THREE.InstancedMesh(g, m, count); mesh.frustumCulled = false; mesh.show = (i, letter) => { const n = letter.charCodeAt(0) - 65; cell.setXY(i, n % 6, 4 - Math.floor(n / 6)); cell.needsUpdate = true; }; return mesh;
	}
	await document.fonts?.load("700 90px Outfit").catch(() => {});
	{ const c = document.createElement("canvas"); c.width = 768; c.height = 640; const x = c.getContext("2d"); x.font = "700 104px Outfit, Arial, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#fff"; for (let i = 0; i < 26; i++) x.fillText(String.fromCharCode(65 + i), i % 6 * 128 + 64, Math.floor(i / 6) * 128 + 70); letters.map = new THREE.CanvasTexture(c); letters.map.anisotropy = 8; letters.map.generateMipmaps = true; }

	/* Word Battle: it types by itself */
	function typing() {
		const rows = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"], keys = [...rows.join("")], caps = new THREE.InstancedMesh(all.key.g, skin, 29), marks = letters(26, 0.25, "#1d2447"), bar = new THREE.Mesh(all.space.g, skin), spots = [], M = new THREE.Object3D(), C = new THREE.Color(), words = ["BATTLE", "WINNER", "LETTER", "WIZARD", "PUZZLE", "VICTOR"];
		caps.frustumCulled = false; rows.forEach((r, y) => [...r].forEach((l, x) => { spots.push([(x - 4.5) * 0.525 + [0, 0.13, 0.39][y], (y - 1.5) * 0.52 + 0.02]); })); for (const p of [[2.49, -0.24], [1.705, 0.28], [2.23, 0.28]]) spots.push(p);
		spots.forEach((p, i) => caps.setColorAt(i, C.set(i > 25 ? "#ff6b57" : "#f7f4ec"))); keys.forEach((l, i) => marks.show(i, l)); const down = spots.map(() => 0);
		const tiles = new THREE.InstancedMesh(all.tile.g, skin, 6), faces = letters(6, 0.66, "#1d2447"), pops = Array.from({ length: 6 }, () => spring(170, 13)); tiles.frustumCulled = false;
		const deck = group(still("board"), caps, marks, at(bar, 0, 0.06, 0.8)), word = group(tiles, faces), g = group(deck, word); deck.scale.setScalar(0.74); deck.rotation.set(0.62, 0, 0); deck.position.set(0, -0.72, 0); word.position.set(0, 1.12, 0.1); word.scale.setScalar(0.78); g.rotation.set(0.05, -0.34, 0);
		let shown = "", press = 0;
		return { g: group(g), tick(t, dt) {
			const long = 2.7, n = Math.floor(t / long), k = t % long, w = words[n % words.length], typed = Math.min(6, Math.floor((k - 0.25) / 0.17) + 1), since = k - 0.25 - (typed - 1) * 0.17, now = k < 0.25 ? -1 : since < 0.12 && typed <= 6 ? keys.indexOf(w[typed - 1]) : -1;
			if (w !== shown) { shown = w; [...w].forEach((l, i) => faces.show(i, l)); pops.forEach(p => { p.x = p.v = 0; }); }
			press += ((k > 1.45 && k < 1.6 ? 1 : 0) - press) * min(1, dt * 30); bar.position.y = 0.06 - press * 0.07;
			spots.forEach(([x, z], i) => { down[i] += ((i === now ? 1 : 0) - down[i]) * min(1, dt * 34); M.rotation.set(0, 0, 0); M.scale.setScalar(1); M.position.set(x, 0.06 - down[i] * 0.09, z); M.updateMatrix(); caps.setMatrixAt(i, M.matrix); if (i < 26) { M.position.y += 0.262; M.rotation.x = -PI / 2; M.updateMatrix(); marks.setMatrixAt(i, M.matrix); } });
			pops.forEach((p, i) => { const s = max(0.001, p.step(i < typed && k > 0.25 && k < long - 0.28 ? 1 : 0, dt)), wave = k > 1.5 ? max(0, sin((k - 1.5 - i * 0.055) * 7)) * (k - 1.5 - i * 0.055 < 0.45 && k - 1.5 > i * 0.055 ? 0.2 : 0) : 0; M.scale.setScalar(s); M.position.set((i - 2.5) * 0.94, (s - 1) * 0.5 + wave + sin(t * 1.4 + i * 0.7) * 0.03, 0); M.rotation.set(0, 0, (i % 2 ? 1 : -1) * 0.04 + (1 - s) * 0.5); M.updateMatrix(); tiles.setMatrixAt(i, M.matrix); M.translateZ(0.147 * s); M.updateMatrix(); faces.setMatrixAt(i, M.matrix); });
			for (const m of [caps, marks, tiles, faces]) m.instanceMatrix.needsUpdate = true; g.position.y = sin(t * 0.9) * 0.05;
		} };
	}

	/* One Armed Drivers */
	function drive() {
		const man = puppet(all.driver, skin), car = still("buggy"), wheels = [[0.69, 0.84], [-0.69, 0.84], [0.69, -0.84], [-0.69, -0.84]].map(([x, z]) => { const w = still("wheel"), spin = group(w), hub = group(spin); hub.position.set(x, 0.36, z); if (x < 0) w.rotation.y = PI; return { hub, spin, front: z > 0 }; }), helm = still("steer"), column = group(helm), seat = at(group(man.m), 0.22, 0.5, -0.27, 0.6);
		column.position.set(0.22, 0.99, 0.2); column.rotation.x = -0.5; const body = group(car, column, seat), road = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.12, 5.2), new THREE.MeshStandardMaterial({ color: "#2a2a33", roughness: 0.9 })); road.position.y = -0.06;
		const dash = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.012, 0.42), new THREE.MeshBasicMaterial({ color: "#f4f4f6" }), 12), edge = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.05, 0.3), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 34), M = new THREE.Object3D(), C = new THREE.Color(); for (let i = 0; i < 34; i++) edge.setColorAt(i, C.set(i % 2 ? "#ff5a4a" : "#f4f4f6")); dash.frustumCulled = edge.frustumCulled = false;
		const g = group(road, dash, edge, shade(2.3, 3.5), body, ...wheels.map(w => w.hub)); g.rotation.set(0.13, -0.72, 0.03, "XYZ"); g.position.set(0.05, -1.05, 0); g.scale.setScalar(1.24); const T = new THREE.Vector3(), pole = new THREE.Vector3(0.9, -0.6, -0.1);
		return { g: group(g), tick(t, dt, look) {
			const s = sin(t * 1.15) * 0.42 + sin(t * 2.7) * 0.12, run = t * 5.2; body.position.y = sin(t * 17) * 0.006 + abs(sin(t * 3.1)) * 0.016; body.rotation.set(sin(t * 3.1) * 0.008, 0, -s * 0.045); helm.rotation.z = -s * 1.5;
			for (const w of wheels) { w.hub.rotation.y = w.front ? s * 0.5 : 0; w.spin.rotation.x = run / 0.36; }
			for (let i = 0; i < 12; i++) { const z = (i % 6) * 0.86 - 2.58 - run % 0.86 + 0.43; M.position.set(i < 6 ? 1.03 : -1.03, 0.005, z); M.scale.set(1, 1, smooth(-2.6, -2.2, z) * (1 - smooth(2.2, 2.6, z))); M.updateMatrix(); dash.setMatrixAt(i, M.matrix); }
			for (let i = 0; i < 34; i++) { const z = (i % 17) * 0.305 - 2.44; M.position.set(i < 17 ? 1.28 : -1.28, 0.02, z); M.scale.setScalar(1); M.updateMatrix(); edge.setMatrixAt(i, M.matrix); } dash.instanceMatrix.needsUpdate = true; edge.instanceMatrix.needsUpdate = true;
			man.by.hips.position.y = 0.62 + sin(t * 6.2) * 0.008; man.set("hips", 0.05, 0, s * 0.08); man.set("chest", 0.1, s * 0.12, s * 0.12); man.set("head", 0.02 - look.y * 0.18, s * 0.5 + look.x * 0.3, -s * 0.16 + sin(t * 2) * 0.03);
			const a = 0.5 - s * 1.5; T.set(cos(a) * 0.19, sin(a) * 0.19, 0).applyEuler(column.rotation).add(column.position).sub(seat.position).divideScalar(0.6); T.y += 0.05; T.z -= 0.2; T.x += 0.03; man.reach("L", T, pole, [-0.12, -0.14, 1]); man.set("scarf", sin(t * 9) * 0.16 - 0.1, sin(t * 7) * 0.35, sin(t * 5) * 0.2);
		} };
	}

	/* Build an AI */
	function build() {
		const bot = puppet(all.robot, skin), fans = [[0.76, 0.68, -0.25, 1], [0.76, 0.14, -0.25, 1], [0.76, -0.4, -0.25, 1], [-0.42, 0.42, -0.155, 1], [-0.72, -0.33, 0.14, 0.82], [-0.14, -0.33, 0.14, 0.82]].map(p => at(still("fan"), ...p));
		const pane = (() => { const c = document.createElement("canvas"); c.width = 128; c.height = 128; const x = c.getContext("2d"), g = x.createLinearGradient(0, 128, 128, 0); [[0, 0.02], [0.3, 0.03], [0.34, 0.16], [0.46, 0.16], [0.5, 0.03], [0.56, 0.03], [0.58, 0.1], [0.62, 0.1], [0.64, 0.02], [1, 0.05]].forEach(([o, a]) => g.addColorStop(o, `rgba(210,240,255,${a})`)); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.Mesh(new THREE.PlaneGeometry(2.16, 2.08), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })); })(); pane.position.z = 0.462;
		const seat = at(group(bot.m), -0.36, 0.83, 0.43, 0.62), pc = group(still("computer"), ...fans, pane, seat), g = group(stage(1.85, "#4dffc3"), shade(3.1, 1.7), pc); pc.position.y = 1.16; pc.rotation.y = -0.42; g.position.y = -1.62; g.scale.setScalar(0.97);
		let next = 1.5, shut = 0;
		return { g: group(g), tick(t, dt, look) {
			fans.forEach((f, i) => { f.rotation.z = -t * (5 + i % 3); }); const wave = smooth(0.2, 0.8, sin(t * 0.55) * 0.5 + 0.5), nod = sin(t * 2.1) * 0.04;
			if (t > next || t < next - 9) { shut = 1; next = t + 1.6 + (t * 7.3 % 1) * 3; } shut = max(0, shut - dt * 7); for (const e of ["eyeL", "eyeR"]) bot.by[e].scale.y = max(0.08, 1 - sin(min(1, shut) * PI) * 1.1);
			bot.by.hips.position.y = 0.62; bot.set("hips", -0.05); bot.set("chest", nod, look.x * 0.15, sin(t * 1.3) * 0.05); bot.set("head", nod * 1.5 - look.y * 0.25 + 0.05, look.x * 0.5 + 0.2, sin(t * 1.3 + 0.6) * 0.1);
			bot.aim("armL", 0.5, -0.8, -0.1); bot.aim("foreL", 0.1, -0.75, 0.45); bot.aim("handL", 0.1, -0.5, 0.8); bot.aim("armR", mix(-0.5, -0.9, wave), mix(-0.8, 0.45, wave), 0.1); bot.aim("foreR", mix(-0.1, -0.35 + sin(t * 8) * 0.4, wave), mix(-0.75, 1, wave), mix(0.45, 0.15, wave)); bot.aim("handR", mix(-0.1, -0.2 + sin(t * 8 - 0.6) * 0.5, wave), mix(-0.5, 1, wave), mix(0.8, 0.1, wave));
			for (const [q, sd] of [["L", 1], ["R", -1]]) { bot.aim("leg" + q, sd * 0.16, -0.1, 1); bot.aim("shin" + q, sd * 0.06, -1, 0.1 + sin(t * 2.6 + sd) * 0.42); }
		} };
	}

	/* Steal An Egg */
	function hatch() {
		const d = puppet(all.dino, skin), egg = group(d.m), up = spring(70, 9), look_ = [spring(40, 9), spring(40, 9)], g = group(stage(1.75, "#a06bff"), shade(3.1, 3.1), still("nest"), egg); g.position.y = -1.25; g.rotation.y = -0.22; g.scale.setScalar(1.16); egg.position.y = 0.05;
		return { g: group(g), tick(t, dt, look) {
			const k = t % 6.5, hide = smooth(4.2, 4.35, k) * (1 - smooth(5.5, 5.75, k)), shake = k > 4.6 && k < 5.5 ? sin(t * 38) * 0.018 : 0; up.step(-hide * 0.5, dt); look_[0].step(look.x, dt); look_[1].step(look.y, dt);
			d.by.body.position.y = 0.7 + up.x + sin(t * 2.2) * 0.015; d.set("shell", 0, 0, shake + sin(t * 1.1) * 0.012); d.set("body", 0, look_[0].x * 0.12, sin(t * 1.1) * 0.03); d.set("skull", -look_[1].x * 0.22 + sin(t * 2.2 + 0.5) * 0.04 - up.v * 0.02, look_[0].x * 0.42 + sin(t * 0.7) * 0.12, sin(t * 0.9) * 0.1); d.set("lid", -up.v * 0.05, look_[0].x * 0.42 + sin(t * 0.7) * 0.12, sin(t * 0.9) * 0.1 + sin(t * 2.6) * 0.03 + up.v * 0.04);
		} };
	}
	return [brawl(), typing(), drive(), build(), hatch()];
}
