import { Button, Details, Heading, Text, Toggle, useSavedState } from "../src/index.ts";

export function CounterApp() {
  const [count, setCount] = useSavedState("count", 0);
  const [loud, setLoud] = useSavedState("loud", false);
  return (
    <>
      <Heading>Counter</Heading>
      <Text>Count: **{loud ? `${count}!!!` : count}**</Text>
      <Button variant="primary" onClick={() => setCount((c) => c + 1)}>
        Increment
      </Button>
      <Button variant="danger" onClick={() => setCount(0)}>
        Reset
      </Button>
      <Toggle checked={loud} onChange={setLoud}>
        Loud mode
      </Toggle>
      <Details summary="Debug">loud={String(loud)}</Details>
    </>
  );
}
