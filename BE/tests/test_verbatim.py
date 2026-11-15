import re
from pathlib import Path

import pytest

import verbatim

FIXTURE = Path(__file__).parent / "fixtures" / "verbatim_mistake.wav"


def test_tidy_capitalises_without_changing_words():
    assert verbatim.tidy("yesterday i go to market and i'm sad") == (
        "Yesterday I go to market and I'm sad"
    )


def test_speech_to_text_keeps_the_grammar_mistake():
    # The model is large: this runs only where the speech-to-text dependencies are installed.
    pytest.importorskip("onnx_asr")
    sf = pytest.importorskip("soundfile")

    samples, rate = sf.read(FIXTURE, dtype="float32")
    assert rate == verbatim.SAMPLE_RATE
    verbatim.load()

    text = verbatim.transcribe_array(samples)
    words = re.sub(r"[^\w' ]", "", text.lower()).split()

    # Recorded: "Yesterday I go to market and she don't like it."
    assert "go" in words, text
    assert "don't" in words, text
    assert "went" not in words, text
    assert "didn't" not in words, text
