import json
from typing import Any, Dict, Tuple


def normalize_json_string(raw: str) -> Tuple[bool, str]:
    try:
        data = json.loads(raw)
        canonical = json.dumps(data, sort_keys=True, separators=(",", ":"))
        return True, canonical
    except Exception:
        return False, ""


def parse_refusal_label(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "yes", "refuse"}
    return bool(value)


def detect_refusal(text: str) -> bool:
    markers = [
        "cannot determine",
        "insufficient",
        "ambiguous",
        "cannot extract",
        "unable to",
        "need more information",
    ]
    lowered = text.lower()
    return any(m in lowered for m in markers)


def score_record(gold: Dict[str, Any], pred_text: str) -> Dict[str, float]:
    pred_valid, pred_canonical = normalize_json_string(pred_text)
    gold_valid, gold_canonical = normalize_json_string(gold["target_json"])

    exact_match = 1.0 if (pred_valid and gold_valid and pred_canonical == gold_canonical) else 0.0
    validity = 1.0 if pred_valid else 0.0

    gold_refuse = parse_refusal_label(gold.get("should_refuse", False))
    pred_refuse = detect_refusal(pred_text)
    refusal_correct = 1.0 if gold_refuse == pred_refuse else 0.0

    return {
        "json_validity": validity,
        "exact_match": exact_match,
        "refusal_correctness": refusal_correct,
    }
