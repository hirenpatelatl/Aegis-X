const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');

const AEGIS_DIR = path.join(os.homedir(), '.aegis');
const JOBS_FILE = path.join(AEGIS_DIR, 'jobs.json');

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 900,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#1e1e1e',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile('src/index.html');
}

if (!fs.existsSync(AEGIS_DIR)) fs.mkdirSync(AEGIS_DIR, { recursive: true });

app.whenReady().then(createWindow);

ipcMain.handle('get-jobs', () => {
  if (fs.existsSync(JOBS_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8'));
    } catch (e) { return []; }
  }
  return [];
});

ipcMain.handle('save-jobs', (event, jobs) => {
  fs.writeFileSync(JOBS_FILE, JSON.stringify(jobs, null, 2));
});

ipcMain.on('run-job', (event, job) => {
  const wd = job.workingDirectory.replace(/^~($|\/|\\)/, `${os.homedir()}$1`);
  
  // We use gemini ask --yolo to ensure it can run shell commands like git/du
  const child = spawn('gemini', ['ask', '--yolo'], {
    cwd: wd,
    env: { 
      ...process.env, 
      PATH: `/opt/homebrew/bin:/usr/local/bin:/Users/krusty/Developer/tools/bin:${process.env.PATH}`,
      FORCE_COLOR: '1',
      GEMINI_CLI_ENABLE_YOLO: 'true'
    },
    shell: true
  });

  // Write prompt to stdin and close it
  child.stdin.write(job.prompt + '\n');
  child.stdin.end();

  child.stdout.on('data', (data) => {
    event.sender.send('job-chunk', { id: job.id, text: data.toString() });
  });

  child.stderr.on('data', (data) => {
    event.sender.send('job-chunk', { id: job.id, text: data.toString() });
  });

  child.on('close', (code) => {
    event.sender.send('job-done', { id: job.id, code });
  });
});

ipcMain.handle('get-ram', () => {
  return new Promise((resolve) => {
    const child = spawn('bash', ['-c', "ps -caxm -orss= | awk '{ sum += $1 } END { print sum/1024/1024 \" GB\" }'"]);
    child.stdout.on('data', (data) => resolve(data.toString().trim() + " GB"));
    child.on('error', () => resolve("Error"));
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
