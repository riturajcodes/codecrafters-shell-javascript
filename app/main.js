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

rl.prompt();

rl.on("line", (line) => {
  const args = line.trim().split(/\s+/);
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
      spawnSync(command, args.slice(1), {
        stdio: "inherit",
      });
    } else {
      console.log(`${command}: command not found`);
    }
  }

  rl.prompt();
});

rl.on("close", () => {
  process.exit(0);
});