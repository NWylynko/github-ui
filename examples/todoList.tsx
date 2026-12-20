import { useState } from "react";
import { Button, Heading, Text, Toggle, Row } from "../src/index.ts";

export function TodoListApp() {
  const [todos, setTodos] = useState([
    { title: "Reproduce the login bug", done: true },
    { title: "Write a failing test", done: true },
    { title: "Fix token refresh race", done: false },
    { title: "Ask for review", done: false },
  ]);
  const left = todos.filter((t) => !t.done).length;
  return (
    <>
      <Heading>✅ Sprint tasks</Heading>
      {todos.map((t, i) => (
        <Row key={t.title}>
          <Toggle
            checked={t.done}
            onChange={(done) => setTodos((ts) => ts.map((x, j) => (j === i ? { ...x, done } : x)))}
          >
            {t.title}
          </Toggle>
        </Row>
      ))}
      <Text>{`**${left}** left`}</Text>
      <Button onClick={() => setTodos((ts) => ts.filter((t) => !t.done))}>Clear completed</Button>
    </>
  );
}
