// Maze generation for Lanterndeep.
//
// A recursive-backtracker carves a perfect maze (exactly one route between
// any two cells, so it is always solvable), then a few extra walls are knocked
// through ("braiding") on deeper levels: loops create route choices, shortcuts
// worth gambling on, and wrong turns that cost you the ghost race.

import { makeSeededRandom, shuffleWith } from "./seeded-random.js";

export const DIRECTIONS = [
  { name: "up", dx: 0, dy: -1, wall: "north", opposite: "south" },
  { name: "right", dx: 1, dy: 0, wall: "east", opposite: "west" },
  { name: "down", dx: 0, dy: 1, wall: "south", opposite: "north" },
  { name: "left", dx: -1, dy: 0, wall: "west", opposite: "east" },
];

export function levelShape(level) {
  const shapes = [
    { cols: 15, rows: 11, loops: 5, needsKey: false, ghostSpeed: 1.55, sight: 3.4, name: "First Chart" },
    { cols: 19, rows: 13, loops: 10, needsKey: true, ghostSpeed: 1.85, sight: 3.2, name: "The Locked Door" },
    { cols: 23, rows: 15, loops: 14, needsKey: true, ghostSpeed: 2.1, sight: 3.0, name: "Ink and Ember" },
    { cols: 27, rows: 17, loops: 18, needsKey: true, ghostSpeed: 2.35, sight: 2.9, name: "The Long Dark" },
    { cols: 31, rows: 19, loops: 24, needsKey: true, ghostSpeed: 2.6, sight: 2.8, name: "Cartographer's Deep" },
  ];
  if (level <= shapes.length) return shapes[level - 1];
  const extra = level - shapes.length;
  return {
    cols: 31 + extra * 2, rows: 19 + extra, loops: 14 + extra * 3,
    needsKey: true, ghostSpeed: 2.6 + extra * 0.12, sight: 2.7,
    name: "Deeper Still " + (extra + 1),
  };
}

export function generateMaze(level, seed) {
  const shape = levelShape(level);
  const random = makeSeededRandom(seed + ":" + level);
  const { cols, rows } = shape;
  const cells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      cells.push({ x, y, north: true, east: true, south: true, west: true, visited: false });
    }
  }
  const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? null : cells[y * cols + x]);

  // Recursive backtracker, iterative so big mazes cannot overflow the stack.
  const stack = [at(0, rows - 1)];
  stack[0].visited = true;
  while (stack.length) {
    const current = stack[stack.length - 1];
    const options = DIRECTIONS
      .map((d) => ({ d, next: at(current.x + d.dx, current.y + d.dy) }))
      .filter((o) => o.next && !o.next.visited);
    if (!options.length) { stack.pop(); continue; }
    const { d, next } = options[Math.floor(random() * options.length)];
    current[d.wall] = false;
    next[d.opposite] = false;
    next.visited = true;
    stack.push(next);
  }
  for (const cell of cells) delete cell.visited;

  braidLoops(cells, cols, rows, shape.loops, random);

  const start = { x: 0, y: rows - 1 };
  const exit = { x: cols - 1, y: 0 };
  return { level, seed, cols, rows, cells, start, exit, shape, at };
}

function braidLoops(cells, cols, rows, loops, random) {
  // Knock through interior walls to add loops: route choice, at a price.
  let opened = 0, guard = 0;
  while (opened < loops && guard++ < loops * 60 + 60) {
    const x = 1 + Math.floor(random() * (cols - 2));
    const y = 1 + Math.floor(random() * (rows - 2));
    const d = DIRECTIONS[Math.floor(random() * 4)];
    const a = cells[y * cols + x];
    const b = cells[(y + d.dy) * cols + (x + d.dx)];
    if (a[d.wall]) { a[d.wall] = false; b[d.opposite] = false; opened++; }
  }
}

export function openNeighbours(maze, cell) {
  const out = [];
  for (const d of DIRECTIONS) {
    if (cell[d.wall]) continue;
    const next = maze.at(cell.x + d.dx, cell.y + d.dy);
    if (next) out.push({ cell: next, dir: d });
  }
  return out;
}

export function deadEnds(maze) {
  return maze.cells.filter((c) => openNeighbours(maze, c).length === 1);
}

// Pickups live in dead ends and far corners: worth the detour, never free.
export function placePickups(maze, shortestRoute, random) {
  const onRoute = new Set(shortestRoute.map((c) => c.x + "," + c.y));
  const ends = shuffleWith(random, deadEnds(maze).filter(
    (c) => !(c.x === maze.start.x && c.y === maze.start.y) &&
           !(c.x === maze.exit.x && c.y === maze.exit.y)));
  const far = shuffleWith(random, maze.cells.filter(
    (c) => !onRoute.has(c.x + "," + c.y) &&
           Math.abs(c.x - maze.start.x) + Math.abs(c.y - maze.start.y) > maze.cols / 2));
  const pool = [...ends, ...far];
  const take = () => pool.shift() || null;

  const keyCell = maze.shape.needsKey ? (ends.find((c) => !onRoute.has(c.x + "," + c.y)) || take()) : null;
  if (keyCell) {
    const i = pool.indexOf(keyCell);
    if (i >= 0) pool.splice(i, 1);
  }
  const pickups = [];
  const add = (kind, cell) => { if (cell) pickups.push({ kind, x: cell.x, y: cell.y, taken: false }); };
  add("key", keyCell);
  add("oil", take()); add("oil", take()); add("oil", take());
  add("fragment", take()); add("fragment", take()); add("fragment", take());
  return pickups;
}
