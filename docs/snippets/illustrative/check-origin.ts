// Checks that a collector origin has the form the platform's authenticated send can reach:
// https, and no port other than 443. OTLP/HTTP's usual port, 4318, is not reachable.

function checkCollectorOrigin(origin: string): string[] {
  const problems: string[] = [];
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return ["The origin is not a URL."];
  }
  if (url.protocol !== "https:") problems.push("Use https. Plain http is not sent.");
  if (url.port !== "") problems.push("Leave the port out. Only 443 is reachable.");
  return problems;
}

const problems = checkCollectorOrigin("<collector-origin>");
console.log(problems.length === 0 ? "The origin has the right form." : problems.join("\n"));
