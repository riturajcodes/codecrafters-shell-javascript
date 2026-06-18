const readline = require("readline");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: "$ ",
});

const builtins = ["type", "echo", "exit", "pwd", "cd"];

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
    rl.prompt();
    return;
  }
  const command = args[0];

  if (command === "echo") {
    console.log(args.slice(1).join(" "));
  }

  else if (command === "pwd") {
    console.log(process.cwd());
  }

  else if (command === "cd") {
    let targetDir = args[1];

    if (targetDir === "~") {
      targetDir = process.env.HOME;
    }

    try {
      process.chdir(targetDir);
    } catch (err) {
      console.log(`cd: ${args[1]}: No such file or directory`);
    }
  }

  else if (command === "type") {
    const toCheck = args[1];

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

  else if (command === "exit") {
    rl.close();
    return;
  }

  else {
    const fullPath = getExecutablePath(command);

    if (fullPath) {
      spawnSync(fullPath, args.slice(1), {
        stdio: "inherit",
        argv0: command,
      });
    } else {
      console.log(`${command}: not found`);
    }
  }

  rl.prompt();
});

rl.on("close", () => {
  process.exit(0);
});