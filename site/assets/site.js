// Small behaviours. Every page reads in full without this file.
document.documentElement.classList.add("js");

const windows = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) if (entry.isIntersecting) entry.target.classList.add("in");
  },
  { threshold: 0.2 },
);
document.querySelectorAll(".win").forEach((win) => windows.observe(win));

// Home: the shirt follows whichever step is in the middle of the space the text has.
const run = document.querySelector(".run");
if (run) {
  const steps = [...run.querySelectorAll("li[data-n]")];
  let waiting = false;
  const follow = () => {
    waiting = false;
    // On a phone the shirt fills the top of the screen and the text runs under it.
    const line = innerHeight * (matchMedia("(max-width: 860px)").matches ? 0.72 : 0.42);
    const step = steps.findLast((li) => li.getBoundingClientRect().top < line) ?? steps[0];
    if (run.dataset.step === step.dataset.n) return;
    run.dataset.step = step.dataset.n;
    run.style.setProperty("--ground", step.dataset.ground);
    run.style.setProperty("--shirt", step.dataset.shirt);
  };
  addEventListener(
    "scroll",
    () => {
      if (!waiting) requestAnimationFrame(follow);
      waiting = true;
    },
    { passive: true },
  );
  follow();
}

// Mockups: choose the shirt colour.
document.querySelectorAll(".swatches button").forEach((button) => {
  button.addEventListener("click", () => {
    const demo = button.closest(".win");
    demo.style.setProperty("--shirt", button.style.getPropertyValue("--c"));
    demo.classList.toggle("dark", "dark" in button.dataset);
    demo.querySelector("[data-colour]").textContent = button.getAttribute("aria-label");
    for (const other of button.parentElement.children)
      other.setAttribute("aria-pressed", String(other === button));
  });
});

// Accept, pick and approve buttons: a pressed button says what was done.
document.querySelectorAll("[data-done]").forEach((button) => {
  const before = button.textContent;
  button.addEventListener("click", () => {
    const on = button.getAttribute("aria-pressed") !== "true";
    if (on && button.dataset.group)
      document.querySelectorAll(`[data-group="${button.dataset.group}"]`).forEach((other) => {
        if (other !== button && other.getAttribute("aria-pressed") === "true") other.click();
      });
    button.setAttribute("aria-pressed", String(on));
    button.textContent = on ? button.dataset.done : before;
    const count = button.closest(".win").querySelector("[data-count]");
    if (count)
      count.textContent = button
        .closest(".win")
        .querySelectorAll('[data-done][aria-pressed="true"]').length;
  });
});

// Messages: a draft, then approved.
document.querySelectorAll("[data-approve]").forEach((button) => {
  const win = button.closest(".win");
  const line = win.querySelector("[data-state]");
  const before = line.textContent;
  button.addEventListener("click", () => {
    const approved = win.querySelector("[data-draft]").classList.toggle("draft") === false;
    button.textContent = approved ? "Undo" : "Approve";
    line.textContent = approved ? "Approved by the seller." : before;
  });
});

// Orders: walk one order along its stages.
document.querySelectorAll("[data-walk]").forEach((button) => {
  const win = button.closest(".win");
  const stages = [...win.querySelectorAll(".chain li")];
  const next = win.querySelector("[data-next]");
  button.addEventListener("click", () => {
    const now = (stages.findIndex((stage) => stage.classList.contains("now")) + 1) % stages.length;
    stages.forEach((stage, i) => {
      stage.classList.toggle("done", i < now);
      stage.classList.toggle("now", i === now);
    });
    next.textContent = stages[now].dataset.say;
  });
});
