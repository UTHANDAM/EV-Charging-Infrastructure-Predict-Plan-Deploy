// EVIQ 3D WebGL Background - ActiveTheory Style
// Generates an interactive particle network representing the EV charging grid.

export function initWebGLBackground() {
  const canvas = document.getElementById('webgl-canvas');
  if (!canvas || typeof THREE === 'undefined') return;

  const scene = new THREE.Scene();
  // Set a deep dark background
  scene.background = new THREE.Color(0x040a0f);
  scene.fog = new THREE.FogExp2(0x040a0f, 0.002);

  const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.z = 200;

  const renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  // Particle System
  const particleCount = 600;
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(particleCount * 3);
  const colors = new Float32Array(particleCount * 3);

  // EVIQ Brand Colors: Volt Green (0xccff00) and Electric Blue (0x00d2ff)
  const color1 = new THREE.Color(0x00d2ff);
  const color2 = new THREE.Color(0xccff00);

  for (let i = 0; i < particleCount; i++) {
    // Spread particles in a 3D volume
    positions[i * 3] = (Math.random() - 0.5) * 800; // x
    positions[i * 3 + 1] = (Math.random() - 0.5) * 800; // y
    positions[i * 3 + 2] = (Math.random() - 0.5) * 800; // z

    // Mix colors based on position
    const mixedColor = color1.clone().lerp(color2, Math.random());
    colors[i * 3] = mixedColor.r;
    colors[i * 3 + 1] = mixedColor.g;
    colors[i * 3 + 2] = mixedColor.b;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  // Create a glowing material for particles
  const material = new THREE.PointsMaterial({
    size: 3,
    vertexColors: true,
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
  });

  const particles = new THREE.Points(geometry, material);
  scene.add(particles);

  // Lines connecting close particles (The "Network" effect)
  const lineMaterial = new THREE.LineBasicMaterial({
    color: 0x00d2ff,
    transparent: true,
    opacity: 0.1,
    blending: THREE.AdditiveBlending
  });

  // We'll update line geometry dynamically in the render loop to connect nearby nodes
  const lineGeometry = new THREE.BufferGeometry();
  const lines = new THREE.LineSegments(lineGeometry, lineMaterial);
  scene.add(lines);

  // Mouse Interaction
  let mouseX = 0;
  let mouseY = 0;
  let targetX = 0;
  let targetY = 0;

  const windowHalfX = window.innerWidth / 2;
  const windowHalfY = window.innerHeight / 2;

  document.addEventListener('mousemove', (event) => {
    mouseX = (event.clientX - windowHalfX) * 0.05;
    mouseY = (event.clientY - windowHalfY) * 0.05;
  });

  // Animation Loop
  const clock = new THREE.Clock();

  function animate() {
    requestAnimationFrame(animate);
    
    const time = clock.getElapsedTime();

    // Smooth camera movement based on mouse
    targetX = mouseX * 0.5;
    targetY = mouseY * 0.5;
    
    camera.position.x += (targetX - camera.position.x) * 0.02;
    camera.position.y += (-targetY - camera.position.y) * 0.02;
    camera.lookAt(scene.position);

    // Slowly rotate the entire particle system
    particles.rotation.y = time * 0.05;
    particles.rotation.x = time * 0.02;
    
    lines.rotation.y = time * 0.05;
    lines.rotation.x = time * 0.02;

    // Optional: Recalculate line connections dynamically based on distance
    // For performance, we'll only do a subset or a static grid in a simple MVP
    
    renderer.render(scene, camera);
  }

  // Handle Resize
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  animate();
}

// Auto-init if the canvas exists
document.addEventListener('DOMContentLoaded', initWebGLBackground);
