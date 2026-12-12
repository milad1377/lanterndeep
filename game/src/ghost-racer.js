// The ghost cartographer: a rival who already knows the shortest route and
// walks it at a steady, beatable pace. It is the clock made visible — every
// wrong turn is ground lost to the pale figure ahead of you.

import { openNeighbours } from "./maze-generator.js";

// Breadth-first shortest path; also gives par, hints and click-to-walk routes.
export function shortestPath(maze, from, to) {
  const key = (c) => c.x + "," + c.y;
  const cameFrom = new Map([[key(from), null]]);
  const queue = [maze.at(from.x, from.y)];
  while (queue.length) {
    const cell = queue.shift();
    if (cell.x === to.x && cell.y === to.y) break;
    for (const { cell: next } of openNeighbours(maze, cell)) {
      if (!cameFrom.has(key(next))) {
        cameFrom.set(key(next), cell);
        queue.push(next);
      }
    }
  }
  if (!cameFrom.has(key(to))) return [];
  const path = [];
  let cell = maze.at(to.x, to.y);
  while (cell) { path.push({ x: cell.x, y: cell.y }); cell = cameFrom.get(key(cell)); }
  return path.reverse();
}

// The full winning route: via the brass key when the exit door is locked.
export function winningRoute(maze, keyCell) {
  if (!keyCell) return shortestPath(maze, maze.start, maze.exit);
  const toKey = shortestPath(maze, maze.start, keyCell);
  const toExit = shortestPath(maze, keyCell, maze.exit);
  return [...toKey, ...toExit.slice(1)];
}

export function createGhost(route, speedCellsPerSecond, graceSeconds) {
  return {
    route, speed: speedCellsPerSecond, grace: graceSeconds,
    travelled: 0, finishedAt: null,
    get progress() { return Math.min(1, this.travelled / Math.max(1, this.route.length - 1)); },
    get done() { return this.travelled >= this.route.length - 1; },
  };
}

export function advanceGhost(ghost, elapsedSeconds) {
  if (elapsedSeconds <= ghost.grace || ghost.done) return;
  ghost.travelled = Math.min(
    ghost.route.length - 1,
    (elapsedSeconds - ghost.grace) * ghost.speed);
  if (ghost.done && ghost.finishedAt === null) {
    ghost.finishedAt = ghost.grace + (ghost.route.length - 1) / ghost.speed;
  }
}

// Smooth position along the route, plus the trail cells already walked.
export function ghostPosition(ghost) {
  const i = Math.min(ghost.route.length - 2, Math.floor(ghost.travelled));
  const t = ghost.travelled - i;
  const a = ghost.route[Math.max(0, i)], b = ghost.route[Math.max(0, i + 1)];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function ghostTrail(ghost) {
  return ghost.route.slice(0, Math.floor(ghost.travelled) + 1);
}

// How far the player still is from finishing, for the race bar and stars.
export function remainingDistance(maze, player, keyCell, hasKey) {
  if (keyCell && !hasKey) {
    return Math.max(0, shortestPath(maze, player, keyCell).length - 1) +
           Math.max(0, shortestPath(maze, keyCell, maze.exit).length - 1);
  }
  return Math.max(0, shortestPath(maze, player, maze.exit).length - 1);
}
