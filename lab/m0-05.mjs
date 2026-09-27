function boom() {
  return new Promise((_resolve, reject) => {
    setTimeout(() => reject(new Error("boom")), 10);
  });
}

try {
  boom();
  console.log("A");
} catch (err) {
  console.log("B");
}

console.log("C");
