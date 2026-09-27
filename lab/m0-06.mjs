const ok = (label, ms) =>
  new Promise((resolve) =>
    setTimeout(() => {
      console.log(label);
      resolve(label);
    }, ms)
  );

const fail = (label, ms) =>
  new Promise((_resolve, reject) =>
    setTimeout(() => {
      console.log(label);
      reject(new Error(label));
    }, ms)
  );

async function main() {
  try {
    await Promise.all([ok("A", 10), fail("B", 20), ok("C", 40)]);
    console.log("D");
  } catch (err) {
    console.log("E");
  }
  console.log("F");
}

main();

// 프로세스가 C를 기다리도록 잠시 살려둔다
setTimeout(() => {}, 100);
