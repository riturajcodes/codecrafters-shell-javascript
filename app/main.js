const readline = require("readline");
const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: "$ ",
});

const builtins = ["type", "echo", "exit", "pwd", "cd", "jobs"];

let jobsList = [];

function prompt() {
  let reaped = false;
  for (const job of jobsList) {
    if (job.status === "Done") {
      const activeJobs = jobsList.slice().sort((a, b) => b.id - a.id);
      let marker = " ";
      if (activeJobs.length > 0 && activeJobs[0].id === job.id) marker = "+";
      else if (activeJobs.length > 1 && activeJobs[1].id === job.id) marker = "-";
      
      const statusStr = job.status.padEnd(24, " ");
      console.log(`[${job.id}]${marker}  ${statusStr}${job.command}`);
      reaped = true;
    }
  }
  if (reaped) {
    jobsList = jobsList.filter(job => job.status !== "Done");
  }
  rl.prompt();
}

function getExecutablePath(command) {
  const paths = (process.env.PATH || "").split(path.delimiter);

  for (const p of paths) {
    const fullPath = path.join(p, command);

    try {
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        fs.accessSync(fullPath, fs.constants.X_OK);
        return fullPath;

      }
    } catch (err) {
        // continue searching
    }
  }

  return null;
}

function parseCommandLine(line) {
  const args = [];
  let currentArg = "";
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let hasActiveArg = false;


  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (inSingleQuote) {
      if (char === "'") {
        inSingleQuote = false;
      } else {
        currentArg += char;
      }
      hasActiveArg = true;
    } else if (inDoubleQuote) {
      if (char === "\\") {
        const nextChar = line[i + 1];
        if (nextChar === '"' || nextChar === "\\" || nextChar === "$" || nextChar === "`" || nextChar === "\n") {
          currentArg += nextChar;
          i++;
        } else {
          currentArg += char;
        }
      } else if (char === '"') {
        inDoubleQuote = false;
      } else {
        currentArg += char;
      }
      hasActiveArg = true;
    } else {
      if (char === "\\") {
        i++;
        if (i < line.length) {
          currentArg += line[i];
          hasActiveArg = true;
        }
      } else if (char === "'") {
        inSingleQuote = true;
        hasActiveArg = true;
      } else if (char === '"') {
        inDoubleQuote = true;
        hasActiveArg = true;
      } else if (/\s/.test(char)) {
        if (hasActiveArg) {
          args.push(currentArg);
          currentArg = "";
          hasActiveArg = false;
        }
      } else {
        currentArg += char;
        hasActiveArg = true;
      }
    }
  }

  if (hasActiveArg) {
    args.push(currentArg);
}

  return args;
}

rl.prompt();

rl.on("line", (line) => {
  const args = parseCommandLine(line);
  if (args.length === 0) {
    prompt();
    return;
  }

  let redirectStdout = null;
  let redirectStderr = null;
  let stdoutAppend = false;
  let stderrAppend = false;

  const cleanArgs = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === ">" || args[i] === "1>") {
      redirectStdout = args[i + 1];
      stdoutAppend = false;
      i++;
    } else if (args[i] === ">>" || args[i] === "1>>") {
      redirectStdout = args[i + 1];
      stdoutAppend = true;
      i++;
    } else if (args[i] === "2>") {
      redirectStderr = args[i + 1];
      stderrAppend = false;
      i++;

    } else if (args[i] === "2>>") {
      redirectStderr = args[i + 1];
      stderrAppend = true;
      i++;
    } else {
      cleanArgs.push(args[i]);
    }
  }

  let background = false;
  if (cleanArgs.length > 0 && cleanArgs[cleanArgs.length - 1] === "&") {
    background = true;
    cleanArgs.pop();
  }

  if (cleanArgs.length === 0) {
    prompt();
    return;
  }

  const command = cleanArgs[0];
  let stdoutFd = null;
  let stderrFd = null;
  
  const originalStdoutWrite = process.stdout.write;
  const originalStderrWrite = process.stderr.write;

  try {
    if (redirectStdout) {
      fs.mkdirSync(path.dirname(redirectStdout), { recursive: true });
      stdoutFd = fs.openSync(redirectStdout, stdoutAppend ? "a" : "w");
      process.stdout.write = function(chunk, encoding, callback) {
        fs.writeSync(stdoutFd, chunk);
        if (callback) callback();
        return true;
      };
    }
    if (redirectStderr) {
      fs.mkdirSync(path.dirname(redirectStderr), { recursive: true });
      stderrFd = fs.openSync(redirectStderr, stderrAppend ? "a" : "w");
      process.stderr.write = function(chunk, encoding, callback) {
        fs.writeSync(stderrFd, chunk);
        if (callback) callback();
        return true;
      };
    }

    if (command === "echo") {
      console.log(cleanArgs.slice(1).join(" "));
    }

    else if (command === "pwd") {
      console.log(process.cwd());
    }

    else if (command === "cd") {
      let targetDir = cleanArgs[1];

      if (targetDir === "~") {
        targetDir = process.env.HOME;
      }

      try {
        process.chdir(targetDir);
      } catch (err) {
        console.log(`cd: ${cleanArgs[1]}: No such file or directory`);
      }
    }

    else if (command === "type") {
      const toCheck = cleanArgs[1];

      if (builtins.includes(toCheck)) {
        console.log(`${toCheck} is a shell builtin`);
      } else {
        const fullPath = getExecutablePath(toCheck);

        if (fullPath) {
          console.log(`${toCheck} is ${fullPath}`);
        } else {
          console.log(`${toCheck}: not found`);
        }
      }
    }

    else if (command === "jobs") {
      for (const job of jobsList) {
        const activeJobs = jobsList.slice().sort((a, b) => b.id - a.id);
        let marker = " ";
        if (activeJobs.length > 0 && activeJobs[0].id === job.id) marker = "+";
        else if (activeJobs.length > 1 && activeJobs[1].id === job.id) marker = "-";
        
        const statusStr = job.status.padEnd(24, " ");
        const cmd = job.status === "Running" ? job.command + " &" : job.command;
        console.log(`[${job.id}]${marker}  ${statusStr}${cmd}`);
      }
      jobsList = jobsList.filter(job => job.status !== "Done");
    }

    else if (command === "exit") {
      rl.close();
      return;
    }

    else {
      const fullPath = getExecutablePath(command);

      if (fullPath) {
        if (background) {
          const child = spawn(fullPath, cleanArgs.slice(1), {
            stdio: [
              "inherit",
              stdoutFd !== null ? stdoutFd : "inherit",
              stderrFd !== null ? stderrFd : "inherit",
            ],
            argv0: command,
          });
          
          let jobId = 1;
          const usedIds = jobsList.map(j => j.id);
          while (usedIds.includes(jobId)) {
            jobId++;
          }
          let commandStr = line.trim();
          if (commandStr.endsWith("&")) {
            commandStr = commandStr.slice(0, -1).trim();
          }
          const job = {
            id: jobId,
            pid: child.pid,
            command: commandStr,
            status: "Running"
          };
          child.on('exit', () => {
            job.status = "Done";
          });
          jobsList.push(job);
          jobsList.sort((a, b) => a.id - b.id);
          
          console.log(`[${jobId}] ${child.pid}`);
        } else {
          spawnSync(fullPath, cleanArgs.slice(1), {
            stdio: [
              "inherit",
              stdoutFd !== null ? stdoutFd : "inherit",
              stderrFd !== null ? stderrFd : "inherit",
            ],
            argv0: command,
          });
        }
      } else {
        console.log(`${command}: not found`);
      }
    }
  } finally {
    process.stdout.write = originalStdoutWrite;
    process.stderr.write = originalStderrWrite;



    if (stdoutFd !== null) fs.closeSync(stdoutFd);
    if (stderrFd !== null) fs.closeSync(stderrFd);
  }

  prompt();
});

rl.on("close", () => {
  process.exit(0);
});