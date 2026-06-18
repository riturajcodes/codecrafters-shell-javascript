const readline = require("readline");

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
  let toCheck = line.split(" ")[1];

  if (builtins.includes(toCheck)) {
    console.log(`${toCheck} is a shell builtin`);
  } else {
    console.log(`${toCheck}: not found`);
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