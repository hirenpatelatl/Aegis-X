const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');

const AEGIS_DIR = path.join(os.homedir(), '.aegis');
const JOBS_FILE = path.join(AEGIS_DIR, 'jobs.json');

let terminalWin = null;
let activeJobId = null;

function createTerminalWindow() {
  if (terminalWin) return;
  
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  
  terminalWin = new BrowserWindow({
    width: 600,
    height: 400,
    x: width - 620, // Bottom Right
    y: height - 420,
    alwaysOnTop: true,
    frame: false,
    backgroundColor: '#000000',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  terminalWin.loadURL(`data:text/html,
    <html>
      <body style="background:black; color:#4ec9b0; font-family:monospace; margin:0; padding:15px; overflow:hidden; border:1px solid #333">
        <div style="font-size:10px; color:#888; margin-bottom:10px; border-bottom:1px solid #222; padding-bottom:5px; -webkit-app-region:drag">AEGIS SIDECAR RUNNER</div>
        <div id="title" style="font-weight:bold; margin-bottom:10px">Waiting for job...</div>
        <pre id="output" style="white-space:pre-wrap; font-size:12px; height:320px; overflow-y:auto; margin:0"></pre>
      </body>
      <script>
        const { ipcRenderer } = require('electron');
        ipcRenderer.on('update', (e, data) => {
            if (data.title) document.getElementById('title').innerText = '> ' + data.title;
            const out = document.getElementById('output');
            if (data.append) {
                out.innerText += data.append;
                out.scrollTop = out.scrollHeight;
            }
            if (data.clear) out.innerText = '';
        });
      </script>
    </html>
  `);
}

app.whenReady().then(() => {
    createTerminalWindow();
    startPolling();
});

function startPolling() {
    setInterval(() => {
        if (!fs.existsSync(JOBS_FILE)) return;
        try {
            const jobs = JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8'));
            const pending = jobs.find(j => j.phase === 'In Progress' && j.id !== activeJobId && j.output.includes('Sent to Sidecar'));
            
            if (pending) {
                runJob(pending, jobs);
            }
        } catch (e) {}
    }, 1000);
}

function runJob(job, allJobs) {
    activeJobId = job.id;
    job.output = ''; // Clear the "Sent to Sidecar" message
    
    terminalWin.show();
    terminalWin.webContents.send('update', { title: job.title, clear: true });

    const wd = job.workingDirectory.replace(/^~($|\/|\\)/, `${os.homedir()}$1`);
    const child = spawn('gemini', ['ask'], {
        cwd: wd,
        env: { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}` },
        shell: true
    });

    child.stdin.write(job.prompt + '\n');
    child.stdin.end();

    child.stdout.on('data', (data) => {
        const text = data.toString();
        job.output += text;
        terminalWin.webContents.send('update', { append: text });
        saveJobs(allJobs);
    });

    child.stderr.on('data', (data) => {
        const text = data.toString();
        job.output += text;
        terminalWin.webContents.send('update', { append: text });
        saveJobs(allJobs);
    });

    child.on('close', (code) => {
        job.phase = code === 0 ? 'Completed' : 'Failed';
        activeJobId = null;
        saveJobs(allJobs);
        setTimeout(() => { if (!activeJobId) terminalWin.hide(); }, 3000);
    });
}

function saveJobs(jobs) {
    fs.writeFileSync(JOBS_FILE, JSON.stringify(jobs, null, 2));
}
