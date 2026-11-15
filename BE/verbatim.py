"""Speech-to-text with a local open-source model: the app's only transcriber.

The model is NVIDIA Parakeet TDT 0.6b v2, run through ONNX Runtime with 8-bit weights. On a
test set of learner sentences with planted grammar mistakes it was the only candidate that
kept every mistake and corrected none: Whisper and gpt-4o-mini-transcribe both quietly
fixed some ("I builded" became "I built"), most often in long lines. It takes no prompt or
script hint, so it writes what it hears. It is also much lighter and faster than Whisper
in transformers: about 1.3 GB of memory where that took about 4 GB, and a fraction of a
second for a short line where that took about 3 s.

The model is loaded once at startup and runs on the CPU in a worker thread.
"""

import logging
import os
import re
import subprocess
import threading
import time

# Any model name onnx-asr knows; see its load_model for the list.
MODEL_ID = os.getenv("VERBATIM_STT_MODEL", "nemo-parakeet-tdt-0.6b-v2")

SAMPLE_RATE = 16000
# Clips up to this length go through the model in one pass. Longer ones are split at
# pauses first, since the model's memory and time grow quickly with length.
ONE_PASS_SECONDS = 30

log = logging.getLogger("dailytongue.verbatim")
log.setLevel(logging.INFO)
if not log.handlers:
    log.addHandler(logging.StreamHandler())

_model = None
_segmented = None
# One transcription at a time: each already uses all the CPU cores.
_lock = threading.Lock()


def keep_full_speed() -> None:
    """Asks Windows not to slow this process down while its window is in the background.

    Windows 11 runs processes whose window isn't in front on the efficiency cores at low
    speed. The backend's terminal is always behind the browser, and there a 4 s line took
    about 3 s to transcribe instead of 0.2 s, and a minute-long one took minutes."""
    if os.name != "nt":
        return
    import ctypes
    from ctypes import wintypes

    class PowerThrottling(ctypes.Structure):
        _fields_ = [
            ("Version", wintypes.ULONG),
            ("ControlMask", wintypes.ULONG),
            ("StateMask", wintypes.ULONG),
        ]

    # Version 1; take control of EXECUTION_SPEED (0x1) and leave it off: never throttle.
    state = PowerThrottling(1, 0x1, 0)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.GetCurrentProcess.restype = wintypes.HANDLE
    kernel32.SetProcessInformation.argtypes = [
        wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD,
    ]
    process_power_throttling = 4  # PROCESS_INFORMATION_CLASS.ProcessPowerThrottling
    if not kernel32.SetProcessInformation(
        kernel32.GetCurrentProcess(), process_power_throttling,
        ctypes.byref(state), ctypes.sizeof(state),
    ):
        log.warning(
            "speech-to-text: couldn't opt out of Windows power throttling (error %s);"
            " transcription may be slow while this window is in the background",
            ctypes.get_last_error(),
        )


def load() -> None:
    """Loads the model once, at startup. Raises if it can't: the app can't hear without it."""
    global _model, _segmented
    import numpy as np
    import onnx_asr
    import onnxruntime

    keep_full_speed()
    started = time.monotonic()
    # ONNX Runtime's default of one thread per core was half as fast here as a few threads
    # (0.39 s against 0.20 s for a 4 s clip) and burned three times the CPU.
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = min(6, os.cpu_count() or 4)
    _model = onnx_asr.load_model(MODEL_ID, quantization="int8", sess_options=options)
    _segmented = _model.with_vad(onnx_asr.load_vad("silero"))
    # The first run is slower than later ones; pay that here, not on the learner's first
    # message.
    _model.recognize(np.zeros(SAMPLE_RATE, dtype=np.float32), sample_rate=SAMPLE_RATE)
    log.info("speech-to-text: loaded %s in %.1fs", MODEL_ID, time.monotonic() - started)


def decode_to_16k_mono(data: bytes):
    """Decodes whatever the browser recorded (webm/opus, mp4, wav) to 16 kHz mono float32."""
    import numpy as np

    result = subprocess.run(
        ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", "pipe:0",
         "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "pipe:1"],
        input=data,
        capture_output=True,
        check=True,
    )
    return np.frombuffer(result.stdout, dtype=np.float32)


def transcribe_array(samples) -> str:
    """Transcribes 16 kHz mono samples, word for word."""
    if _model is None:
        raise RuntimeError("speech-to-text model is not loaded")
    with _lock:
        if len(samples) <= ONE_PASS_SECONDS * SAMPLE_RATE:
            text = _model.recognize(samples, sample_rate=SAMPLE_RATE)
        else:
            segments = _segmented.recognize(samples, sample_rate=SAMPLE_RATE)
            text = " ".join(segment.text for segment in segments)
    return " ".join(text.split())


def tidy(text: str) -> str:
    """Light cleanup for display: capitalises "I" and the first letter. Words, and so
    mistakes, are left exactly as heard."""
    text = re.sub(r"\bi\b", "I", text)
    return text[:1].upper() + text[1:]


def transcribe_bytes(data: bytes) -> str:
    """Decodes and transcribes recorded audio. Blocking: run it in a thread."""
    return tidy(transcribe_array(decode_to_16k_mono(data)))
