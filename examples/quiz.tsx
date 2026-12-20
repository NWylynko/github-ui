import { Button, Heading, Row, Text, useSavedState } from "../src/index.ts";

const QUESTIONS = [
  { q: "Which HTTP status means *Gone*?", options: ["404", "410", "451"], answer: "410" },
  {
    q: "What does `git rebase -i` stand for?",
    options: ["interactive", "inline", "incremental"],
    answer: "interactive",
  },
  {
    q: "Which header carries a webhook's HMAC on GitHub?",
    options: ["X-Hub-Signature-256", "Authorization", "X-GitHub-Event"],
    answer: "X-Hub-Signature-256",
  },
];

export function QuizApp() {
  const [i, setI] = useSavedState("i", 0);
  const [score, setScore] = useSavedState("score", 0);
  const [picked, setPicked] = useSavedState<string | null>("picked", null);
  if (i >= QUESTIONS.length) return <Heading>{`🏁 You scored ${score} / ${QUESTIONS.length}`}</Heading>;
  const { q, options, answer } = QUESTIONS[i];
  const pick = (o: string) => {
    if (picked) return;
    setPicked(o);
    if (o === answer) setScore((s) => s + 1);
  };
  return (
    <>
      <Heading>{`🧠 Quiz · question ${i + 1} of ${QUESTIONS.length}`}</Heading>
      <Text>{q}</Text>
      <Row>
        {options.map((o) => (
          <Button
            key={o}
            variant={picked && o === answer ? "primary" : picked === o ? "danger" : "default"}
            onClick={() => pick(o)}
          >
            {o}
          </Button>
        ))}
      </Row>
      {picked && <Text>{picked === answer ? "✅ Correct!" : `❌ It was **${answer}**.`}</Text>}
      {picked && <Button onClick={() => (setI((n) => n + 1), setPicked(null))}>Next question →</Button>}
    </>
  );
}
