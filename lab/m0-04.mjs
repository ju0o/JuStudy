const t0 = Date.now();

const call = (label, ms) =>
  new Promise((resolve) =>
    setTimeout(() => {
      console.log(label);
      resolve(label);
    }, ms)
  );

async function main() {
  await call("A", 30);
  await call("B", 20);
  await call("C", 10);
  console.log("D");
  // stdout을 더럽히지 않도록 시간은 stderr로 찍는다
  console.error(`elapsed=${Date.now() - t0}ms`);
}

main();
