// Presentation only. Dates, rewards and the draw are enforced on the server.
export function dayStatus(date,today,opened) {
  return opened.includes(date)?'done':date===today?'today':date<today?'missed':'future';
}
