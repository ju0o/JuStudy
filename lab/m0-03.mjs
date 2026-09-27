const wait = (ms, label) => new Promise((resolve) => setTimeout(() => resolve(label), ms));

console.log("A");

async function main() {
  console.log("B");
  const result = await wait(10, "C");
  console.log(result);
  console.log("D");
}

main();

console.log("E");
