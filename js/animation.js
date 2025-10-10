// Prevent requestAnimationFrame from being throttled or paused when the tab is inactive
// https://github.com/brian-girko/always-active/blob/529122e8cd14ac8046b6796242f37831e523a087/v3/data/inject/main.js#L179
window.requestAnimationFrame = new Proxy(window.requestAnimationFrame, {
  apply(target, self, args) {
    const id = setTimeout(function () {
      args[0](performance.now());
    }, 0);
    return id;
  },
});

window.cancelAnimationFrame = new Proxy(window.cancelAnimationFrame, {
  apply(target, self, args) {
    clearTimeout(args[0]);
    return Reflect.apply(target, self, args);
  },
});
