import { useState } from "react";
import { Button, Heading, Row, Text } from "../src/index.ts";

type Cell = "X" | "O" | null;
const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];
const winnerOf = (b: Cell[]) =>
  LINES.map(([a, c, d]) => (b[a] && b[a] === b[c] && b[a] === b[d] ? b[a] : null)).find(Boolean) ?? null;

export function TicTacToeApp() {
  const [board, setBoard] = useState<Cell[]>(["X", null, null, null, "O", null, null, null, "X"]);
  const turn: Cell = board.filter(Boolean).length % 2 === 0 ? "X" : "O";
  const winner = winnerOf(board);
  const full = board.every(Boolean);
  const play = (i: number) => {
    if (!board[i] && !winner) setBoard((b) => b.map((c, j) => (j === i ? turn : c)));
  };
  return (
    <>
      <Heading>⭕ Tic-tac-toe</Heading>
      {[0, 1, 2].map((r) => (
        <Row key={r}>
          {[0, 1, 2].map((c) => (
            <Button
              key={c}
              minWidth={48}
              variant={board[r * 3 + c] === "X" ? "primary" : board[r * 3 + c] === "O" ? "danger" : "default"}
              onClick={() => play(r * 3 + c)}
            >
              {board[r * 3 + c] ?? " "}
            </Button>
          ))}
        </Row>
      ))}
      <Text>{winner ? `**${winner} wins!**` : full ? "**Draw.**" : `${turn} to play`}</Text>
      <Button onClick={() => setBoard(Array(9).fill(null))}>New game</Button>
    </>
  );
}
