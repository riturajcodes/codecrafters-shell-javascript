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

rl.on("line", async (line) => {
  const args = parseCommandLine(line);
  if (args.length === 0) {
    prompt();
    return;
  }

  let background = false;
  if (args.length > 0 && args[args.length - 1] === "&") {
    background = true;
    args.pop();
  }

  const pipelineSegments = [];
  let currentSegment = [];
  for (const arg of args) {
    if (arg === "|") {
      pipelineSegments.push(currentSegment);
      currentSegment = [];
    } else {
      currentSegment.push(arg);
    }
  }
  pipelineSegments.push(currentSegment);

  const segmentParsed = pipelineSegments.map(segmentArgs => {
    let redirectStdout = null;
    let redirectStderr = null;
    let stdoutAppend = false;
    let stderrAppend = false;
    const cleanArgs = [];
    for (let i = 0; i < segmentArgs.length; i++) {
      if (segmentArgs[i] === ">" || segmentArgs[i] === "1>") {
        redirectStdout = segmentArgs[i + 1];
        stdoutAppend = false;
        i++;
      } else if (segmentArgs[i] === ">>" || segmentArgs[i] === "1>>") {
        redirectStdout = segmentArgs[i + 1];
        stdoutAppend = true;
        i++;
      } else if (segmentArgs[i] === "2>") {
        redirectStderr = segmentArgs[i + 1];
        stderrAppend = false;
        i++;
      } else if (segmentArgs[i] === "2>>") {
        redirectStderr = segmentArgs[i + 1];
        stderrAppend = true;
        i++;
      } else {
        cleanArgs.push(segmentArgs[i]);
      }
    }
    return { cleanArgs, redirectStdout, redirectStderr, stdoutAppend, stderrAppend };
  });

  let previousStdoutPipe = null;
  let previousStdoutString = null;
  const childPromises = [];
  let lastJobId = null;
  let lastChildPid = null;

  for (let i = 0; i < segmentParsed.length; i++) {
    const { cleanArgs, redirectStdout, redirectStderr, stdoutAppend, stderrAppend } = segmentParsed[i];
    if (cleanArgs.length === 0) continue;

    const command = cleanArgs[0];
    const isFirst = i === 0;
    const isLast = i === segmentParsed.length - 1;

    let stdoutFd = null;
    let stderrFd = null;

    if (redirectStdout) {
      fs.mkdirSync(path.dirname(redirectStdout), { recursive: true });
      stdoutFd = fs.openSync(redirectStdout, stdoutAppend ? "a" : "w");
    }
    if (redirectStderr) {
      fs.mkdirSync(path.dirname(redirectStderr), { recursive: true });
      stderrFd = fs.openSync(redirectStderr, stderrAppend ? "a" : "w");
    }

    const isBuiltin = builtins.includes(command);

    if (isBuiltin) {
      if (!isFirst && previousStdoutPipe) {
        previousStdoutPipe.resume(); // drain unused pipe to avoid blocking
      }

      let builtinOutput = "";
      const originalStdoutWrite = process.stdout.write;
      const originalStderrWrite = process.stderr.write;

      try {
        process.stdout.write = function(chunk, encoding, callback) {
          if (redirectStdout) {
            fs.writeSync(stdoutFd, chunk);
          } else if (!isLast) {
            builtinOutput += chunk;
          } else {
            originalStdoutWrite.call(process.stdout, chunk, encoding, callback);
          }
          if (callback) callback();
          return true;
        };

        process.stderr.write = function(chunk, encoding, callback) {
          if (redirectStderr) {
            fs.writeSync(stderrFd, chunk);
          } else {
            originalStderrWrite.call(process.stderr, chunk, encoding, callback);
          }
          if (callback) callback();
          return true;
        };

        if (command === "echo") {
          console.log(cleanArgs.slice(1).join(" "));
        } else if (command === "pwd") {
          console.log(process.cwd());
        } else if (command === "cd") {
          let targetDir = cleanArgs[1];
          if (targetDir === "~") targetDir = process.env.HOME;
          try {
            process.chdir(targetDir);
          } catch (err) {
            console.log(`cd: ${cleanArgs[1]}: No such file or directory`);
          }
        } else if (command === "type") {
          const toCheck = cleanArgs[1];
          if (builtins.includes(toCheck)) {
            console.log(`${toCheck} is a shell builtin`);
          } else {
            const fullPath = getExecutablePath(toCheck);
            if (fullPath) console.log(`${toCheck} is ${fullPath}`);
            else console.log(`${toCheck}: not found`);
          }
        } else if (command === "jobs") {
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
        } else if (command === "exit") {
          rl.close();
          return;
        }
      } finally {
        process.stdout.write = originalStdoutWrite;
        process.stderr.write = originalStderrWrite;
      }

      if (!isLast && !redirectStdout) {
        previousStdoutString = builtinOutput;
        previousStdoutPipe = null;
      } else {
        previousStdoutString = null;
      }

      if (stdoutFd !== null) fs.closeSync(stdoutFd);
      if (stderrFd !== null) fs.closeSync(stderrFd);

    } else {
      const fullPath = getExecutablePath(command);
      if (!fullPath) {
        console.log(`${command}: not found`);
        if (!isFirst && previousStdoutPipe) previousStdoutPipe.resume();
        previousStdoutPipe = null;
        previousStdoutString = null;
        if (stdoutFd !== null) fs.closeSync(stdoutFd);
        if (stderrFd !== null) fs.closeSync(stderrFd);
        continue;
      }

      const stdioArray = [
        isFirst ? 'inherit' : 'pipe',
        isLast ? (stdoutFd !== null ? stdoutFd : 'inherit') : 'pipe',
        stderrFd !== null ? stderrFd : 'inherit'
      ];

      const child = spawn(fullPath, cleanArgs.slice(1), { stdio: stdioArray, argv0: command });

      if (!isFirst) {
        if (previousStdoutString !== null) {
          child.stdin.write(previousStdoutString);
          child.stdin.end();
        } else if (previousStdoutPipe !== null) {
          previousStdoutPipe.pipe(child.stdin);
        }
      }

      if (!isLast && !redirectStdout) {
        previousStdoutPipe = child.stdout;
        previousStdoutString = null;
      } else {
        previousStdoutPipe = null;
        previousStdoutString = null;
      }

      if (stdoutFd !== null) fs.closeSync(stdoutFd);
      if (stderrFd !== null) fs.closeSync(stderrFd);

      if (background && isLast) {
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
        child.on('exit', () => { job.status = "Done"; });
        jobsList.push(job);
        jobsList.sort((a, b) => a.id - b.id);
        lastJobId = jobId;
        lastChildPid = child.pid;
      } else {
        const promise = new Promise(resolve => {
          child.on('exit', resolve);
          child.on('error', resolve);
        });
        childPromises.push(promise);
      }
    }
  }

  if (background && lastJobId !== null) {
    console.log(`[${lastJobId}] ${lastChildPid}`);
  } else {
    if (childPromises.length > 0) {
      await Promise.all(childPromises);
    }
  }

  prompt();
});

rl.on("close", () => {
  process.exit(0);
});