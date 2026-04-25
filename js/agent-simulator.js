// EVIQ Agent Simulator
// Simulates a LangGraph/LangChain agent execution sequence in the terminal UI

document.addEventListener('DOMContentLoaded', () => {
  const input = document.getElementById('agent-input');
  const terminalBody = document.getElementById('terminal-output');
  const agentResults = document.getElementById('agent-results');
  
  if (!input || !terminalBody || !agentResults) return;

  const typeSound = new Audio(); // optional if we wanted sounds

  function addTerminalLine(text, className = 'terminal-line') {
    const div = document.createElement('div');
    div.className = className;
    terminalBody.appendChild(div);
    
    // Auto scroll
    terminalBody.scrollTop = terminalBody.scrollHeight;

    // Simulate typing effect
    let i = 0;
    const speed = 15; // ms per char
    
    function typeWriter() {
      if (i < text.length) {
        div.innerHTML += text.charAt(i);
        i++;
        setTimeout(typeWriter, speed);
      }
    }
    typeWriter();
  }

  function addInstantLine(html, className = 'terminal-line') {
    const div = document.createElement('div');
    div.className = className;
    div.innerHTML = html;
    terminalBody.appendChild(div);
    terminalBody.scrollTop = terminalBody.scrollHeight;
  }

  const agentSequence = [
    { delay: 500,  type: 'action', text: 'Parsing intent: "Find optimal location for fast charger in Bangalore South"' },
    { delay: 1500, type: 'tool',   text: 'Invoking Tool: [Query_VAHAN_DB]' },
    { delay: 2500, type: 'output', text: 'Found 45,210 registered EVs in Bangalore South RTO (KA-05, KA-41, KA-51).' },
    { delay: 3000, type: 'tool',   text: 'Invoking Tool: [Query_EVyatra_Stations]' },
    { delay: 4500, type: 'output', text: 'Identified 12 existing public DC Fast Chargers in radius.' },
    { delay: 5000, type: 'tool',   text: 'Invoking Tool: [Run_LSTM_Demand_Forecast]' },
    { delay: 7000, type: 'output', text: 'Projected demand in 12 months: +14,000 EVs. Current Ratio: 1:3700. Target Ratio: 1:100.' },
    { delay: 7500, type: 'tool',   text: 'Invoking Tool: [KMeans_Spatial_Clustering]' },
    { delay: 9000, type: 'output', text: 'Identified high-density cluster gap: Koramangala 4th Block.' },
    { delay: 10000, type: 'action', text: 'Generating final deployment plan...' }
  ];

  function runAgentSimulation() {
    // Show Loader
    agentResults.innerHTML = `
      <div class="loader-spinner"></div>
      <p style="color: var(--mint);">Agent is processing data pipelines...</p>
    `;

    let currentTime = 0;
    
    agentSequence.forEach(step => {
      setTimeout(() => {
        if (step.type === 'tool') {
          addInstantLine(`> ${step.text}`, 'terminal-line tool-call');
        } else if (step.type === 'output') {
          addInstantLine(step.text, 'terminal-line tool-output');
        } else {
          addTerminalLine(step.text);
        }
      }, step.delay);
    });

    // Final Report
    setTimeout(() => {
      agentResults.innerHTML = `
        <div class="agent-final-report">
          <div class="report-section">
            <h4>Recommended Deployment Site</h4>
            <div class="data-grid">
              <div class="data-item">
                <span class="data-label">Cluster Region</span>
                <span class="data-value">Koramangala 4th Block</span>
              </div>
              <div class="data-item">
                <span class="data-label">Coordinates</span>
                <span class="data-value">12.9345° N, 77.6266° E</span>
              </div>
            </div>
          </div>
          
          <div class="report-section">
            <h4>Capacity Recommendation</h4>
            <div class="data-grid">
              <div class="data-item">
                <span class="data-label">Charger Configuration</span>
                <span class="data-value">2x 50kW DC, 4x 22kW AC</span>
              </div>
              <div class="data-item">
                <span class="data-label">Est. Daily Throughput</span>
                <span class="data-value">140 vehicles/day</span>
              </div>
            </div>
          </div>

          <button class="button button-primary" style="width: 100%; margin-top: 1rem;">Export Deployment Plan (PDF)</button>
        </div>
      `;
      addInstantLine('✅ Plan generation complete. Output rendered to dashboard.', 'terminal-line tool-call');
    }, 11000);
  }

  input.addEventListener('keypress', function (e) {
    if (e.key === 'Enter' && input.value.trim() !== '') {
      const userCmd = input.value;
      input.value = '';
      input.disabled = true; // disable while running

      addInstantLine(`<span style="color: var(--text);">❯ ${userCmd}</span>`);
      runAgentSimulation();

      setTimeout(() => {
        input.disabled = false;
        input.focus();
      }, 11500);
    }
  });
});
