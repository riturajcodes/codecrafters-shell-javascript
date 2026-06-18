const readline = require("readline");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: "$ ",
});

// TODO: Uncomment the code below to pass the first stage
rl.prompt();

const keywords = []
rl.on("line", (line) => {
  let command = line.split()[0]
  if (keywords.includes(command)){
    console.log(`${command}: command found`)
  }else if (command == "exit") {
    rl.close();
    return
  } else {
    console.log(`${command}: command not found`)
  }
  rl.prompt()
})