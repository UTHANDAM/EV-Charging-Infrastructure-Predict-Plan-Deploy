// EVIQ SOS Simulator
// Simulates the P2P network broadcasting and connection sequence

document.addEventListener('DOMContentLoaded', () => {
  const btnTrigger = document.getElementById('btn-trigger-sos');
  const btnCancel = document.getElementById('btn-cancel-sos');
  const panelInitial = document.getElementById('sos-initial');
  const panelActive = document.getElementById('sos-active');
  const statusFeed = document.getElementById('sos-status-feed');
  const radar = document.querySelector('.radar');

  let simulationInterval;
  let startTime;

  if (!btnTrigger) return;

  const sequence = [
    { time: 1000, msg: "GPS locked: Lat 12.9716, Lng 77.5946" },
    { time: 2500, msg: "Broadcasting distress signal to P2P grid..." },
    { time: 4000, msg: "Pinged 14 community helpers within 5km radius." },
    { time: 5500, msg: "Pinged 3 authorized Tata EV Service Centers.", action: addRadarDot, x: '20%', y: '30%', type: 'service' },
    { time: 7000, msg: "Helper 'Rajesh K.' (Nexon EV) received signal.", action: addRadarDot, x: '80%', y: '70%', type: 'helper' },
    { time: 9000, msg: "Helper 'Rajesh K.' accepted request! ETA: 12 mins.", action: highlightDot },
    { time: 11000, msg: "Establishing direct WebSocket connection...", success: true }
  ];

  btnTrigger.addEventListener('click', () => {
    panelInitial.style.display = 'none';
    panelActive.style.display = 'block';
    statusFeed.innerHTML = `
      <div class="status-item">
        <span class="timestamp">00:00</span>
        <span class="msg">Initializing geolocation...</span>
      </div>
    `;
    
    // Clear old dots
    document.querySelectorAll('.radar-dot:not(.user-dot)').forEach(dot => dot.remove());

    startTime = Date.now();
    runSimulation();
  });

  btnCancel.addEventListener('click', () => {
    clearTimeout(simulationInterval);
    panelActive.style.display = 'none';
    panelInitial.style.display = 'block';
  });

  function runSimulation() {
    let stepIndex = 0;

    function nextStep() {
      if (stepIndex >= sequence.length) return;
      const step = sequence[stepIndex];
      
      simulationInterval = setTimeout(() => {
        const elapsed = Math.floor((Date.now() - startTime) / 1000);
        const timeStr = `00:${elapsed.toString().padStart(2, '0')}`;
        
        const div = document.createElement('div');
        div.className = `status-item ${step.success ? 'success' : ''}`;
        div.innerHTML = `<span class="timestamp">${timeStr}</span><span class="msg">${step.msg}</span>`;
        statusFeed.appendChild(div);
        
        // Auto scroll
        statusFeed.scrollTop = statusFeed.scrollHeight;

        if (step.action) {
          step.action(step.x, step.y, step.type);
        }

        stepIndex++;
        nextStep();
      }, step.time - (stepIndex > 0 ? sequence[stepIndex-1].time : 0));
    }

    nextStep();
  }

  function addRadarDot(x, y, type) {
    const dot = document.createElement('div');
    dot.className = `radar-dot ${type}-dot`;
    dot.style.left = x;
    dot.style.top = y;
    radar.appendChild(dot);
  }

  function highlightDot() {
    const dot = document.querySelector('.helper-dot');
    if (dot) {
      dot.classList.add('accepted');
    }
  }
});
