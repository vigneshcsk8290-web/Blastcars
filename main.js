// ====== BLAST CAR RACING ENGINE V2 ====== //
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87CEEB);
scene.fog = new THREE.FogExp2(0x87CEEB, 0.003);

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 1500);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

// Level System Mechanics
let currentLevel = 1;
let maxLevels = 10;
let gameState = "START";
let startTime = 0;
let totalLaps = 2; // For faster progression through levels
let playerLives = 3;

let nitroFuel = 5;
let nitroCooldown = 0;
let finishPositionCounter = 1;
let invulnerableTime = 0;

// Physics (Fully unrestricted steering)
let pSpeed = 0;
let baseMaxSpeed = 2.5;
let maxSpeed = baseMaxSpeed;
let acceleration = 0.04;
let drag = 0.02;
let steeringSpeed = 0.06;

// Entities
let player;
let aiRiders = [];
let racersData = [];
let obstacles = [];
let powerups = [];
let speedPads = [];

// VFX
let smokeGeometry = new THREE.BufferGeometry();
let smokeMaterial = new THREE.PointsMaterial({ color: 0x555555, size: 4, transparent: true, opacity: 0.8 });
let smokeObj = new THREE.Points(smokeGeometry, smokeMaterial);
scene.add(smokeObj);

let fireGeometry = new THREE.BufferGeometry();
let fireMaterial = new THREE.PointsMaterial({ color: 0xff5500, size: 6, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending });
let fireObj = new THREE.Points(fireGeometry, fireMaterial);
scene.add(fireObj);

let smokeData = [], fireData = [];

// Audio System
let audioCtx, engineOsc, engineGain;
let lastOut = 0;
function initAudio() {
    if (audioCtx) return;
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();

    engineOsc = audioCtx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 50;
    let filter = audioCtx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 500;
    engineGain = audioCtx.createGain(); engineGain.gain.value = 0.2;
    engineOsc.connect(filter); filter.connect(engineGain); engineGain.connect(audioCtx.destination);
    engineOsc.start();

    // Crowd cheering baseline (Pink Noise loop)
    let noiseBuf = audioCtx.createBuffer(1, audioCtx.sampleRate * 2, audioCtx.sampleRate);
    let output = noiseBuf.getChannelData(0);
    for (let i = 0; i < output.length; i++) {
        let white = Math.random() * 2 - 1;
        output[i] = (lastOut + (0.02 * white)) / 1.02; lastOut = output[i];
    }
    let crowdSrc = audioCtx.createBufferSource(); crowdSrc.buffer = noiseBuf; crowdSrc.loop = true;
    let crowdGain = audioCtx.createGain(); crowdGain.gain.value = 0.8;
    crowdSrc.connect(crowdGain); crowdGain.connect(audioCtx.destination); crowdSrc.start();
}

function playCrashSound() {
    if (!audioCtx) return;
    let osc = audioCtx.createOscillator(); osc.type = 'square';
    let gain = audioCtx.createGain(); osc.connect(gain); gain.connect(audioCtx.destination);
    osc.frequency.setValueAtTime(150, audioCtx.currentTime); osc.frequency.exponentialRampToValueAtTime(40, audioCtx.currentTime + 0.5);
    gain.gain.setValueAtTime(1, audioCtx.currentTime); gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.5);
    osc.start(); osc.stop(audioCtx.currentTime + 0.5);
}

// Inputs & Mobile Detection
let keys = { w: false, a: false, s: false, d: false, shift: false };

// Procedural Track Logic
let trackCurve;
let trackRadiusBase = 250;

let countdownIntervalId = null;

// UI Selection
const uiStart = document.getElementById('start-screen');
const uiCount = document.getElementById('countdown');
const countText = document.getElementById('count-text');
const uiHud = document.getElementById('hud');
const uiEnd = document.getElementById('end-screen');
const lblLevelDisplay = document.getElementById('level-display');

init();

function init() {
    setupLights();

    player = createCar(0xff0000, 0x111111);
    scene.add(player);
    for (let i = 0; i < 15; i++) {
        let ai = createCar(Math.random() * 0xffffff, 0x111111);
        scene.add(ai);
        aiRiders.push(ai);
    }

    document.getElementById('start-btn').addEventListener('click', startCountdown);
    document.getElementById('restart-btn').addEventListener('click', () => { buildLevel(currentLevel); startCountdown(); });
    document.getElementById('next-level-btn').addEventListener('click', () => {
        if (currentLevel < maxLevels) currentLevel++;
        buildLevel(currentLevel);
        startCountdown();
    });

    window.addEventListener('resize', onWindowResize);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);

    setupMobileControls();
    buildEnvironmentBase(); // Re-adds stadium!
    buildLevel(currentLevel);

    camera.position.set(0, 300, 400);
    camera.lookAt(0, 0, 0);
    animate();
}

function setupMobileControls() {
    document.getElementById('mobile-controls').style.display = 'block';

    const bindMulti = (id, prop) => {
        let el = document.getElementById(id);
        // Supports both Touch and Mouse interaction
        el.addEventListener('touchstart', (e) => { e.preventDefault(); keys[prop] = true; });
        el.addEventListener('touchend', (e) => { e.preventDefault(); keys[prop] = false; });
        el.addEventListener('mousedown', (e) => { e.preventDefault(); keys[prop] = true; });
        el.addEventListener('mouseup', (e) => { e.preventDefault(); keys[prop] = false; });
        el.addEventListener('mouseleave', (e) => { e.preventDefault(); keys[prop] = false; });
    };
    bindMulti('btn-left', 'a');
    bindMulti('btn-right', 'd');
    bindMulti('btn-brake', 's');
    bindMulti('btn-accel', 'w');
    bindMulti('btn-nitro', 'shift');
}

function setupLights() {
    scene.add(new THREE.AmbientLight(0xffcdca, 1.0));
    let dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
    dirLight.position.set(100, 200, 50); dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048; dirLight.shadow.mapSize.height = 2048;
    dirLight.shadow.camera.top = 400; dirLight.shadow.camera.bottom = -400;
    dirLight.shadow.camera.left = -400; dirLight.shadow.camera.right = 400;
    scene.add(dirLight);
}

// ==== PROCEDURAL TEXTURE GENERATION ====
function createSponsorBanner() {
    let canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 128;
    let ctx = canvas.getContext('2d');
    ctx.fillStyle = "#222222"; ctx.fillRect(0, 0, 1024, 128);
    ctx.font = "bold 60px Arial"; ctx.fillStyle = "#ffcc00"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (let i = 0; i < 4; i++) ctx.fillText(["BLAST RACING", "SPEED", "MAX DRIFT", "🔥"][i], 128 + (i * 256), 64);
    let tex = new THREE.CanvasTexture(canvas); tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(20, 1);
    return tex;
}

function createCrowdTexture() {
    let canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 512;
    let ctx = canvas.getContext('2d');
    ctx.fillStyle = "#555555"; ctx.fillRect(0, 0, 1024, 512);
    const colors = ["#ff0000", "#00ff00", "#0000ff", "#ffffff", "#ffff00", "#ff00ff", "#ff8800"];
    for (let i = 0; i < 15000; i++) {
        ctx.fillStyle = colors[Math.floor(Math.random() * colors.length)];
        ctx.beginPath(); ctx.arc(Math.random() * 1024, Math.random() * 512, 6, 0, Math.PI * 2); ctx.fill();
    }
    let tex = new THREE.CanvasTexture(canvas); tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(20, 5);
    return tex;
}

function createCheckeredTexture() {
    let canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 128;
    let ctx = canvas.getContext('2d');
    ctx.fillStyle = "white"; ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = "black";
    for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 2; j++) {
            if ((i + j) % 2 === 0) ctx.fillRect(i * 64, j * 64, 64, 64);
        }
    }
    let tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(4, 1);
    return tex;
}

// Re-adds Massive Stadium Ring
function buildEnvironmentBase() {
    // Ground Grass
    const groundGeo = new THREE.PlaneGeometry(3000, 3000);
    const groundMat = new THREE.MeshLambertMaterial({ color: 0x2d6829 }); // Dark grass
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Stadium Crowd Cylinders scaling the whole scene!
    let crowdTex = createCrowdTexture();
    const crowdGeo = new THREE.CylinderGeometry(800, 750, 150, 64, 1, true);
    const crowdMat = new THREE.MeshLambertMaterial({ map: crowdTex, side: THREE.DoubleSide });
    const stadium = new THREE.Mesh(crowdGeo, crowdMat);
    stadium.position.y = 75;
    scene.add(stadium);
}

// ==== PROCEDURAL 10 LEVELS SPLINE BUILDER ====
function buildLevel(level) {
    lblLevelDisplay.innerText = "Level " + level;
    document.getElementById('start-btn').innerText = "START LEVEL " + level;

    obstacles.forEach(o => scene.remove(o)); obstacles = [];
    powerups.forEach(p => scene.remove(p)); powerups = [];
    speedPads.forEach(s => scene.remove(s)); speedPads = [];
    for (let i = scene.children.length - 1; i >= 0; i--) {
        const c = scene.children[i];
        if (c.name === 'Env') scene.remove(c);
    }

    let pts = [];
    let numPoints = 20;
    for (let i = 0; i < numPoints; i++) {
        let angle = (i / numPoints) * Math.PI * 2;
        let diffBump = level * 10;
        let r = trackRadiusBase + (Math.sin(angle * (level % 3 + 1)) * diffBump) + (Math.cos(angle * 2) * diffBump);
        pts.push(new THREE.Vector3(Math.cos(angle) * r, 0.1, Math.sin(angle) * r));
    }
    trackCurve = new THREE.CatmullRomCurve3(pts, true);

    // Safe Flattened Tube Road
    let trackGeo = new THREE.TubeGeometry(trackCurve, 200, 35, 8, true);
    let trackMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
    let trackMesh = new THREE.Mesh(trackGeo, trackMat);
    trackMesh.scale.y = 0.05;
    trackMesh.name = 'Env';
    trackMesh.receiveShadow = true;
    scene.add(trackMesh);

    // Finish Line
    let finishLineTex = createCheckeredTexture();
    let flMat = new THREE.MeshLambertMaterial({ map: finishLineTex });
    let flGeo = new THREE.PlaneGeometry(70, 10);
    let finishLine = new THREE.Mesh(flGeo, flMat);
    let stPt = trackCurve.getPointAt(0);
    let stTangent = trackCurve.getTangentAt(0);
    finishLine.position.copy(stPt);
    finishLine.position.y = 0.15; // float above road
    finishLine.rotation.x = -Math.PI / 2;
    finishLine.rotation.z = Math.atan2(stTangent.x, stTangent.z);
    finishLine.name = 'Env';
    scene.add(finishLine);

    // Discrete Track Boundaries (Boxes) to prevent twisting culling bugs
    let segments = 250;
    let trackLenEstimate = trackRadiusBase * 2 * Math.PI;
    let wallGeom = new THREE.BoxGeometry(3, 8, (trackLenEstimate / segments) + 5);
    let wallMatSponsor = new THREE.MeshLambertMaterial({ map: createSponsorBanner(), color: 0xffffff });

    let wallGroup = new THREE.Group();
    wallGroup.name = 'Env';

    for (let i = 0; i < segments; i++) {
        let t = i / segments;
        let pt = trackCurve.getPointAt(t);
        let tangent = trackCurve.getTangentAt(t);
        let normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();

        let leftW = new THREE.Mesh(wallGeom, wallMatSponsor);
        leftW.position.copy(pt).add(normal.clone().multiplyScalar(35));
        leftW.position.y = 4;
        leftW.lookAt(leftW.position.clone().add(tangent));
        wallGroup.add(leftW);

        let rightW = new THREE.Mesh(wallGeom, wallMatSponsor);
        rightW.position.copy(pt).add(normal.clone().multiplyScalar(-35));
        rightW.position.y = 4;
        rightW.lookAt(rightW.position.clone().add(tangent));
        wallGroup.add(rightW);
    }
    scene.add(wallGroup);

    // Add Sand Block Obstacles
    let numObstacles = level * 4;
    let obsGeo = new THREE.BoxGeometry(5, 5, 5);
    let obsMat = new THREE.MeshLambertMaterial({ color: 0xd2b48c }); // sand
    for (let i = 0; i < numObstacles; i++) {
        let t = Math.random();
        let pt = trackCurve.getPointAt(t);
        let tangent = trackCurve.getTangentAt(t);
        let normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
        let offset = (Math.random() - 0.5) * 60; // Spread across track width

        let obs = new THREE.Mesh(obsGeo, obsMat);
        obs.position.copy(pt).add(normal.multiplyScalar(offset));
        obs.position.y = 4.35; obs.castShadow = true;
        scene.add(obs); obstacles.push(obs);
    }

    // Add Nitro Powerups (Blue glowing octahedrons)
    let puGeo = new THREE.OctahedronGeometry(2);
    let puMat = new THREE.MeshBasicMaterial({ color: 0x00ffff, wireframe: true });
    for (let i = 0; i < level * 3; i++) {
        let t = Math.random();
        let pt = trackCurve.getPointAt(t);
        let tangent = trackCurve.getTangentAt(t);
        let normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
        let offset = (Math.random() - 0.5) * 60;

        let pu = new THREE.Mesh(puGeo, puMat);
        pu.position.copy(pt).add(normal.multiplyScalar(offset));
        pu.position.y = 3;
        scene.add(pu); powerups.push(pu);
    }

    // Add Speed Pads (Yellow ground strips)
    let spGeo = new THREE.PlaneGeometry(8, 20);
    let spMat = new THREE.MeshBasicMaterial({ color: 0xffff00, transparent: true, opacity: 0.6 });
    for (let i = 0; i < level * 2; i++) {
        let t = Math.random();
        let pt = trackCurve.getPointAt(t);
        let tangent = trackCurve.getTangentAt(t);
        let normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
        let offset = (Math.random() - 0.5) * 50;

        let sp = new THREE.Mesh(spGeo, spMat);
        sp.position.copy(pt).add(normal.multiplyScalar(offset));
        sp.position.y = 0.2;
        sp.rotation.x = -Math.PI / 2;
        sp.rotation.z = Math.atan2(tangent.x, tangent.z);
        scene.add(sp); speedPads.push(sp);
    }

    resetRacers();
}

function resetRacers() {
    let startPt = trackCurve.getPointAt(0);
    let stTangent = trackCurve.getTangentAt(0);

    racersData = [{ obj: player, isPlayer: true }];
    aiRiders.forEach(ai => racersData.push({ obj: ai, isPlayer: false }));

    racersData.forEach((r, i) => {
        r.lap = 1; r.finished = false; r.time = 0; r.progress = 0;
        let normal = new THREE.Vector3(-stTangent.z, 0, stTangent.x).normalize();

        let row = Math.floor(i / 4);
        let col = i % 4; // 0, 1, 2, 3
        let offset = (col - 1.5) * 12; // -18, -6, 6, 18
        let backOff = row * -15;

        r.obj.position.copy(startPt).add(normal.clone().multiplyScalar(offset)).add(stTangent.clone().multiplyScalar(backOff));
        r.obj.position.y = 1.85;
        r.obj.lookAt(r.obj.position.clone().add(stTangent));

        // Flatten rotation cleanly to avoid flying
        r.obj.rotation.x = 0; r.obj.rotation.z = 0;

        r.speed = 0;
    });
}

function createCar(mainCol, roofCol) {
    const grp = new THREE.Group();
    let isSportsCar = Math.random() > 0.5;

    let cMesh = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1, 5), new THREE.MeshPhongMaterial({ color: mainCol }));
    cMesh.position.y = 1; cMesh.castShadow = true; grp.add(cMesh);

    let rGeo = isSportsCar ? new THREE.BoxGeometry(2, 0.6, 2) : new THREE.BoxGeometry(2, 0.8, 2.5);
    let rMesh = new THREE.Mesh(rGeo, new THREE.MeshPhongMaterial({ color: roofCol, shininess: 100 }));
    rMesh.position.set(0, 1.8, isSportsCar ? -0.2 : -0.5); rMesh.castShadow = true; grp.add(rMesh);

    if (isSportsCar) {
        let spMesh = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 0.8), new THREE.MeshPhongMaterial({ color: 0x222222 }));
        spMesh.position.set(0, 1.6, -2.2); grp.add(spMesh);
        let sPl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.6, 0.2), new THREE.MeshPhongMaterial({ color: 0x222222 }));
        sPl.position.set(0.8, 1.3, -2.2); grp.add(sPl);
        let sPr = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.6, 0.2), new THREE.MeshPhongMaterial({ color: 0x222222 }));
        sPr.position.set(-0.8, 1.3, -2.2); grp.add(sPr);
    }

    let mkW = (x, z) => { let w = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.6, 12), new THREE.MeshLambertMaterial({ color: 0x111111 })); w.rotation.z = Math.PI / 2; w.position.set(x, 0.5, z); grp.add(w); };
    mkW(1.4, 1.5); mkW(-1.4, 1.5); mkW(1.4, -1.5); mkW(-1.4, -1.5);
    return grp;
}

// ==== FLOW LOGIC ====
function startCountdown() {
    if (countdownIntervalId !== null) {
        clearInterval(countdownIntervalId);
        countdownIntervalId = null;
    }
    initAudio();
    uiStart.classList.add('hidden'); uiEnd.classList.add('hidden'); uiCount.classList.remove('hidden');
    gameState = "COUNTDOWN";
    let cnt = 3; countText.innerText = cnt;

    countdownIntervalId = setInterval(() => {
        cnt--;
        if (cnt > 0) countText.innerText = cnt;
        else if (cnt === 0) { countText.innerText = "GO!"; countText.style.color = "#00ff00"; }
        else {
            clearInterval(countdownIntervalId);
            countdownIntervalId = null;
            uiCount.classList.add('hidden'); countText.style.color = "white";
            startGame();
        }
    }, 1000);
}

function startGame() {
    uiHud.classList.remove('hidden');
    gameState = "PLAY";
    startTime = performance.now();
    playerLives = 3; document.getElementById('lives-counter').innerText = "❤️❤️❤️";
    pSpeed = 0;
    nitroFuel = 5;
    nitroCooldown = 0;
    finishPositionCounter = 1;
    invulnerableTime = 0;
}

function onKeyDown(e) { if (e.key.toLowerCase() === 'w' || e.key === 'ArrowUp') keys.w = true; if (e.key.toLowerCase() === 'a' || e.key === 'ArrowLeft') keys.a = true; if (e.key.toLowerCase() === 's' || e.key === 'ArrowDown') keys.s = true; if (e.key.toLowerCase() === 'd' || e.key === 'ArrowRight') keys.d = true; if (e.key === 'Shift') keys.shift = true; }
function onKeyUp(e) { if (e.key.toLowerCase() === 'w' || e.key === 'ArrowUp') keys.w = false; if (e.key.toLowerCase() === 'a' || e.key === 'ArrowLeft') keys.a = false; if (e.key.toLowerCase() === 's' || e.key === 'ArrowDown') keys.s = false; if (e.key.toLowerCase() === 'd' || e.key === 'ArrowRight') keys.d = false; if (e.key === 'Shift') keys.shift = false; }
function onWindowResize() { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); }

// ==== MAIN LOOP ====
function animate() {
    requestAnimationFrame(animate);
    if (gameState === "START") { camera.position.x = Math.cos(performance.now() / 5000) * 350; camera.position.z = Math.sin(performance.now() / 5000) * 350; camera.lookAt(0, 0, 0); }
    if (gameState === "PLAY") { updatePlayer(); updateAI(); updateCamera(); updateHUD(); }
    updateParticles(); renderer.render(scene, camera);
}

function updatePlayer() {
    let targetFov = 65;
    let dt = 1 / 60;

    if (invulnerableTime > 0) {
        invulnerableTime -= dt;
    }

    if (nitroCooldown > 0) {
        nitroCooldown -= dt;
        if (nitroCooldown <= 0) nitroCooldown = 0;
    }

    // Ultrafast NITRO Logic
    if (keys.shift && pSpeed > 0.5 && nitroCooldown <= 0 && nitroFuel > 0) {
        nitroFuel -= dt;
        if (nitroFuel <= 0) {
            nitroFuel = 0;
            nitroCooldown = 5; // 5-second cooldown
        }
        maxSpeed = baseMaxSpeed * 2.5;
        pSpeed += 0.1; // Massive Boost!
        targetFov = 95;
        triggerFire(player);
    } else {
        maxSpeed = baseMaxSpeed;
    }

    let nitroText = "";
    if (nitroCooldown > 0) {
        nitroText = "Nitro: COOLDOWN (" + Math.ceil(nitroCooldown) + "s)";
        document.getElementById('nitro-display').style.color = "red";
    } else {
        nitroText = "Nitro: " + Math.ceil(nitroFuel) + "s";
        document.getElementById('nitro-display').style.color = "#ff9900";
    }
    document.getElementById('nitro-display').innerText = nitroText;

    if (camera.fov !== targetFov) { camera.fov = targetFov; camera.updateProjectionMatrix(); }
    if (engineOsc) engineOsc.frequency.value = 50 + (pSpeed * 40);

    if (keys.w) pSpeed += acceleration;
    if (keys.s) pSpeed -= acceleration * 2;

    // Fixed Steering to Avoid Pitching & Flying
    if (pSpeed > 0) {
        // We modify ONLY the global Y rotation
        if (keys.a) player.rotation.y += steeringSpeed;
        if (keys.d) player.rotation.y -= steeringSpeed;
    }

    pSpeed -= drag;
    if (pSpeed < 0) pSpeed = 0;
    if (pSpeed > maxSpeed) pSpeed = maxSpeed;

    // Movement explicitly along X and Z
    player.position.x += Math.sin(player.rotation.y) * pSpeed;
    player.position.z += Math.cos(player.rotation.y) * pSpeed;
    player.position.y = 1.85; // EXACT GROUND ALIGNMENT OVER ROAD MESH

    // Visual Leaning on Z
    player.rotation.z = (keys.a ? 0.1 : keys.d ? -0.1 : 0) * (pSpeed / maxSpeed);
    player.rotation.x = 0; // Prevent front-back pitching completely

    // Powerup Check for Player
    for (let i = powerups.length - 1; i >= 0; i--) {
        let pu = powerups[i];
        pu.rotation.y += 0.05;
        pu.rotation.x += 0.03;
        if (pu.position.distanceToSquared(player.position) < 25) {
            nitroFuel = 5; // Refill Nitro!
            nitroCooldown = 0;
            scene.remove(pu);
            powerups.splice(i, 1);
        }
    }

    checkCollisionsAndProgress(racersData[0]);
}

function checkCollisionsAndProgress(data) {
    if (data.finished) return;
    let obj = data.obj;

    // Find closest segment to track progress
    let closestT = 0, minDist = Infinity;
    for (let i = 0; i < 100; i++) {
        let t = (data.progress + (i / 1000)) % 1;
        let pt = trackCurve.getPointAt(t);
        let dist = pt.distanceToSquared(obj.position);
        if (dist < minDist) { minDist = dist; closestT = t; }
    }

    if (data.progress > 0.9 && closestT < 0.1) {
        data.lap++;
        if (data.lap > totalLaps) {
            data.finished = true; data.time = performance.now() - startTime;
            data.finishRank = finishPositionCounter++;
            if (data.isPlayer) endGame(false);
        }
    }
    data.progress = closestT;

    // Track Boundaries Check
    let pt = trackCurve.getPointAt(closestT);
    let distFromCenter = Math.sqrt(minDist);
    if (distFromCenter > 33) { // Hits either wall
        if (data.isPlayer) crashPlayer();
        else {
            // AI Bounce
            obj.position.copy(pt); obj.position.y = 1.85;
            obj.lookAt(pt.clone().add(trackCurve.getTangentAt(closestT)));
        }
    }

    // Obstacles Check
    if (data.isPlayer && invulnerableTime <= 0) {
        for (let o of obstacles) {
            if (o.position.distanceToSquared(obj.position) < 30) {
                crashPlayer();
                o.position.y = -100; // destroy block
                break;
            }
        }

        // Car-to-Car collision
        for (let ai of aiRiders) {
            if (ai.position.distanceToSquared(obj.position) < 20) {
                crashPlayer();
                break;
            }
        }
    }

    // Speed Pad Check (Works for AI and Player)
    for (let sp of speedPads) {
        if (sp.position.distanceToSquared(obj.position) < 50) {
            if (data.isPlayer) pSpeed += 0.02; // Boost!
            else data.speed += 0.02;
        }
    }
}

function crashPlayer() {
    triggerExplosion(player.position.x, player.position.z);
    playCrashSound();
    playerLives--;
    document.getElementById('lives-counter').innerText = "❤️".repeat(Math.max(0, playerLives)) + "💀".repeat(3 - playerLives);

    if (playerLives <= 0) {
        // DEAD!
        racersData[0].finished = true; racersData[0].time = 999999;
        pSpeed = 0;
        endGame(true);
    } else {
        // Reset Car
        pSpeed = 0;
        let pt = trackCurve.getPointAt(racersData[0].progress);
        player.position.copy(pt); player.position.y = 1.85;
        let tangent = trackCurve.getTangentAt(racersData[0].progress);
        player.lookAt(pt.clone().add(tangent));
        // Ensure grounded rotation
        player.rotation.x = 0; player.rotation.z = 0;

        // Temporary invulnerability
        invulnerableTime = 2.0;
    }
}

function updateAI() {
    for (let i = 1; i < racersData.length; i++) {
        let r = racersData[i];
        if (r.finished) continue;

        let idealT = (r.progress + 0.005) % 1;
        let targetPt = trackCurve.getPointAt(idealT);

        let dx = targetPt.x - r.obj.position.x;
        let dz = targetPt.z - r.obj.position.z;
        let angleToTarget = Math.atan2(dx, dz);

        r.speed = maxSpeed * 0.85;

        r.obj.position.x += Math.sin(angleToTarget) * r.speed;
        r.obj.position.z += Math.cos(angleToTarget) * r.speed;
        r.obj.position.y = 1.85;

        // Smooth rotation locking out pitch
        r.obj.rotation.y = angleToTarget;
        r.obj.rotation.x = 0; r.obj.rotation.z = 0;

        checkCollisionsAndProgress(r);
    }
}

function updateCamera() {
    // Rigidly lock behind car so it feels like "going straight"
    let relCamOffset = new THREE.Vector3(0, 8, 25);
    // Apply offset manually using Heading Rotation to prevent chaotic rolling/pitching!
    let targetX = player.position.x + Math.sin(player.rotation.y) * -25;
    let targetZ = player.position.z + Math.cos(player.rotation.y) * -25;

    let dest = new THREE.Vector3(targetX, player.position.y + 8, targetZ);
    camera.position.lerp(dest, 0.3);
    camera.lookAt(player.position.x, player.position.y + 2, player.position.z);
}

function updateHUD() {
    document.getElementById('speedometer').innerText = Math.floor((pSpeed / baseMaxSpeed) * 200) + " km/h";
    document.getElementById('lap-counter').innerText = "Lap: " + Math.min(racersData[0].lap, totalLaps) + " / " + totalLaps;
    if (!racersData[0].finished) document.getElementById('timer').innerText = formatTime(performance.now() - startTime);

    let rank = 1;
    if (racersData[0].finished && racersData[0].finishRank) {
        rank = racersData[0].finishRank;
    } else {
        let playerScore = racersData[0].lap * 1000 + racersData[0].progress;
        for (let i = 1; i < racersData.length; i++) {
            let score = 0;
            if (racersData[i].finished) {
                // If finished, rank highly
                score = 1000000 - racersData[i].finishRank;
            } else {
                score = racersData[i].lap * 1000 + racersData[i].progress;
            }
            if (score > playerScore) rank++;
        }
    }
    document.getElementById('rank-display').innerText = "Rank: " + rank + " / " + racersData.length;
}

function endGame(died) {
    gameState = "END";
    uiHud.classList.add('hidden'); uiEnd.classList.remove('hidden');

    let title = document.getElementById('winner-title');
    let stars = document.getElementById('star-grade');
    document.getElementById('next-level-btn').style.display = (died || currentLevel === maxLevels) ? "none" : "block";

    const lbEl = document.getElementById('leaderboard');
    if (lbEl) {
        const rows = racersData
            .map((r, i) => ({ r, label: r.isPlayer ? 'You' : 'Rival ' + i }))
            .sort((A, B) => {
                const a = A.r, b = B.r;
                if (a.finished && b.finished) {
                    const ra = a.finishRank != null ? a.finishRank : 999;
                    const rb = b.finishRank != null ? b.finishRank : 999;
                    return ra - rb;
                }
                if (a.finished && !b.finished) return -1;
                if (!a.finished && b.finished) return 1;
                return (b.lap * 1000 + b.progress) - (a.lap * 1000 + a.progress);
            });
        lbEl.innerHTML = '<div class="lb-title">Results</div>' + rows.map((row, pos) => {
            const { r, label } = row;
            let timeStr = '—';
            if (r.finished && r.time < 999999) timeStr = formatTime(r.time);
            else if (r.finished) timeStr = 'DNF';
            const mark = r.isPlayer ? ' ▶' : '';
            return `<div class="lb-row">${pos + 1}. ${label} — ${timeStr}${mark}</div>`;
        }).join('');
    }

    if (died) {
        title.innerText = "CRASHED OUT!"; title.style.color = "red";
        stars.innerText = "💀💀💀";
    } else {
        let rank = racersData[0].finishRank || 1;
        title.innerText = "POSITION: " + rank;
        title.style.color = "#00eeff";

        if (rank === 1) stars.innerText = "⭐⭐⭐";
        else if (rank <= 3) stars.innerText = "⭐⭐";
        else stars.innerText = "⭐";
    }
}

function formatTime(ms) {
    const totalSec = Math.floor(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    const milli = Math.floor(ms % 1000);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}:${String(milli).padStart(3, '0')}`;
}

function triggerFire(obj) {
    // Generate exhaust fire locally based on True heading
    let targetX = obj.position.x + Math.sin(obj.rotation.y) * -3.5;
    let targetZ = obj.position.z + Math.cos(obj.rotation.y) * -3.5;

    for (let i = 0; i < 3; i++) { fireData.push({ x: targetX, y: 1.5, z: targetZ, vx: (Math.random() - 0.5) * 0.5, vy: (Math.random() - 0.5) * 0.5, vz: (Math.random() - 0.5) * 0.5, life: 1.0 }); }
}

function triggerExplosion(x, z) {
    for (let i = 0; i < 80; i++) { smokeData.push({ x: x, y: 2, z: z, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 3 + 1, vz: (Math.random() - 0.5) * 3, life: 1.0 }); }
}

function _processParticles(dataArr, geo) {
    let positions = [], alive = [];
    for (let p of dataArr) {
        if (p.life > 0) { p.x += p.vx; p.y += p.vy; p.z += p.vz; p.life -= 0.05; positions.push(p.x, p.y, p.z); alive.push(p); }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    return alive;
}

function updateParticles() {
    smokeData = _processParticles(smokeData, smokeGeometry);
    fireData = _processParticles(fireData, fireGeometry);
}
