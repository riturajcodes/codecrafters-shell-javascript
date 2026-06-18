const readline = require("readline");
const fs = require("fs");
const path = require("path");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: "$ ",
});

// TODO: Uncomment the code below to pass the first stage
rl.prompt();

let builtins = ["type", "echo", "exit"]

rl.on("line", (line) => {
  let command = line.split(" ")[0]
  
  if (command == "echo"){
    console.log(`${line.slice(5)}`)
  }
  
  else if (command === "type") {
    const toCheck = line.split(" ")[1];

    if (builtins.includes(toCheck)) {
      console.log(`${toCheck} is a shell builtin`);
    } else {
      const paths = (process.env.PATH || "").split(path.delimiter);
      let foundPath = null;

      for (const p of paths) {
        const fullPath = path.join(p, toCheck);
        try {
          if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
            fs.accessSync(fullPath, fs.constants.X_OK);
            foundPath = fullPath;
            break;
          }
        } catch (e) {}
      }

      if (foundPath) {
        console.log(`${toCheck} is ${foundPath}`);
      } else {
        console.log(`${toCheck}: not found`);
      }
    }
  }
  
  else if (command == "exit") {
    rl.close();
    return
  }
  
  else {
    console.log(`${command}: not found`)
  }
  rl.prompt()
})