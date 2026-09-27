"""Jev question sets. Answers are precomputed once (jev/precompute.py) and the
simulator only reads the stored table, so wording changes here mean a rerun.

Two calls, matching how the online engine would pay for them:
  * verify — only for grey-zone requests: one Noul per cached candidate, all in
    one call over a shared state.
  * admit  — per request, prompt only: cacheability Nouls + answer-length Score.
"""

from __future__ import annotations

from typesafe_sdk import Noul, NoulCriteria, Score

MAX_PROMPT_CHARS = 2_000
MAX_ANSWER_CHARS = 1_200  # enough to show what the cached answer covers


def _clip(text: str, n: int) -> str:
    return text if len(text) <= n else text[:n] + " …[truncated]"


def verify_state(new_prompt: str, entries: list[tuple[str, str | None]], context: list[str] | None = None) -> dict:
    """entries: (cached prompt, cached answer or None) per candidate.

    QQP entries have no answer text. The question is posed on the cached
    *request* either way: would the answer written for it be right here?
    """
    cached = []
    for prompt, answer in entries:
        e = {"prompt": _clip(prompt, MAX_PROMPT_CHARS)}
        if answer:
            e["answer"] = _clip(answer, MAX_ANSWER_CHARS)
        cached.append(e)
    state = {"new_prompt": _clip(new_prompt, MAX_PROMPT_CHARS), "cached_entries": cached}
    if context:  # live chat: earlier turns the new prompt may lean on
        state["conversation_so_far"] = [_clip(m, 500) for m in context[-4:]]
    return state


def verify_questions(n: int) -> dict[str, Noul]:
    return {
        f"reuse_{i}": Noul(
            instructions=(
                f"A semantic cache holds `cached_entries[{i}]`: an earlier user prompt and, when "
                f"present, the answer that was served for it. Would serving that same answer to the "
                f"user who sent `new_prompt` correctly answer `new_prompt`?"
            ),
            criteria=NoulCriteria(
                true=(
                    "Both prompts ask for the same information with the same constraints, so one "
                    "answer is correct for both, even if the wording differs."
                ),
                false=(
                    "The prompts differ in subject, entity, quantity, constraint, or intent, so the "
                    "cached answer would be wrong, incomplete, or off-topic for `new_prompt`."
                ),
            ),
        )
        for i in range(n)
    }


def admit_state(prompt: str, context: list[str] | None = None) -> dict:
    state = {"prompt": _clip(prompt, MAX_PROMPT_CHARS)}
    if context:
        state["conversation_so_far"] = [_clip(m, 500) for m in context[-4:]]
    return state


# Ordered levels. Phase 3 maps each level to a token count fitted on chat
# output_tokens, for the per-node energy model.
LENGTH_LEVELS = [
    "One word, number, or yes/no.",
    "One or two sentences.",
    "One short paragraph.",
    "Several paragraphs, a list of steps, or a short code snippet.",
    "A long document: an essay, a full program, a detailed plan, or a long list.",
]

ADMIT_QUESTIONS = {
    "time_sensitive": Noul(
        instructions=(
            "Does the correct answer to `prompt` depend on the current date, the time, live data, "
            "or recent events, so the same answer could become wrong within days?"
        ),
    ),
    "personal": Noul(
        instructions=(
            "Does answering `prompt` depend on details specific to this one user, such as their "
            "own text, files, data, account, or situation, that a different user sending a "
            "similar prompt would not share?"
        ),
    ),
    "creative": Noul(
        instructions=(
            "Does `prompt` ask for original creative or open-ended generation, such as a story, "
            "poem, joke, brainstorm, or persona role-play, where each user expects a fresh response "
            "rather than a single correct answer?"
        ),
    ),
    "answer_length": Score(
        instructions="How long is a good answer to `prompt`?",
        criteria=LENGTH_LEVELS,
    ),
}
