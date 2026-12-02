 
import re
import math
import unicodedata
 
from datetime import datetime, timedelta, timezone
 
 
# ==========================================
# CONFIGURATION
# ==========================================
 
MAX_HISTORY_SECONDS = 7 * 24 * 60 * 60
 
 
# ==========================================
# ENGLISH AND FRENCH NUMBERS
# ==========================================
 
NUMBER_WORDS = {
    # English
    "a": 1,
    "an": 1,
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "eleven": 11,
    "twelve": 12,
    "thirteen": 13,
    "fourteen": 14,
    "fifteen": 15,
    "sixteen": 16,
    "seventeen": 17,
    "eighteen": 18,
    "nineteen": 19,
    "twenty": 20,
    "thirty": 30,
    "forty": 40,
    "fifty": 50,
    "sixty": 60,
    "half": 0.5,
 
    # French
    "un": 1,
    "une": 1,
    "deux": 2,
    "trois": 3,
    "quatre": 4,
    "cinq": 5,
    "six": 6,
    "sept": 7,
    "huit": 8,
    "neuf": 9,
    "dix": 10,
    "onze": 11,
    "douze": 12,
    "treize": 13,
    "quatorze": 14,
    "quinze": 15,
    "seize": 16,
    "vingt": 20,
    "trente": 30,
    "quarante": 40,
    "cinquante": 50,
    "soixante": 60,
    "demi": 0.5,
    "demie": 0.5
}
 
 
# ==========================================
# TIME UNITS
# ==========================================
 
TIME_UNITS = {
    # English
    "second": 1,
    "seconds": 1,
    "sec": 1,
    "secs": 1,
    "minute": 60,
    "minutes": 60,
    "min": 60,
    "mins": 60,
    "hour": 3600,
    "hours": 3600,
    "hr": 3600,
    "hrs": 3600,
    "day": 86400,
    "days": 86400,
 
    # French
    "seconde": 1,
    "secondes": 1,
    "heure": 3600,
    "heures": 3600,
    "jour": 86400,
    "jours": 86400
}
 
 
# ==========================================
# NORMALIZE QUESTION
# ==========================================
 
def normalize_question(question):
 
    if not isinstance(question, str):
        return ""
 
    question = question.lower().strip()
 
    # Remove French accents
    question = unicodedata.normalize(
        "NFKD",
        question
    )
 
    question = "".join(
        character
        for character in question
        if not unicodedata.combining(character)
    )
 
    # Normalize apostrophes and hyphens
    question = question.replace("’", "'")
    question = question.replace("-", " ")
 
    # Normalize decimal commas
    question = re.sub(
        r"(?<=\d),(?=\d)",
        ".",
        question
    )
 
    # Remove repeated whitespace
    question = re.sub(
        r"\s+",
        " ",
        question
    )
 
    return question.strip()
 
 
# ==========================================
# CONVERT NUMBER WORDS TO NUMBERS
# ==========================================
 
def convert_number(value):
 
    value = value.strip().lower()
 
    # Numeric values
    try:
        number = float(value)
 
        if math.isfinite(number):
            return number
 
        return None
 
    except ValueError:
        pass
 
    # Direct word conversion
    if value in NUMBER_WORDS:
        return float(NUMBER_WORDS[value])
 
    # Compound numbers
    words = value.split()
 
    words = [
        word for word in words
        if word not in {"and", "et"}
    ]
 
    if not words:
        return None
 
    # Examples:
    # twenty five
    # trente cinq
    # dix sept
 
    if len(words) == 2:
 
        first = NUMBER_WORDS.get(words[0])
        second = NUMBER_WORDS.get(words[1])
 
        if first is None or second is None:
            return None
 
        if first in {
            10, 20, 30, 40, 50, 60
        } and 1 <= second <= 9:
 
            return float(first + second)
 
    return None
 
 
# ==========================================
# BUILD REGULAR EXPRESSIONS
# ==========================================
 
NUMBER_WORD_PATTERN = "|".join(
    re.escape(word)
    for word in sorted(
        NUMBER_WORDS,
        key=len,
        reverse=True
    )
)
 
NUMBER_PATTERN = (
    rf"(?:"
    rf"\d+(?:\.\d+)?"
    rf"|"
    rf"(?:{NUMBER_WORD_PATTERN})"
    rf"(?:\s+(?:(?:and|et)\s+)?"
    rf"(?:{NUMBER_WORD_PATTERN}))?"
    rf")"
)
 
UNIT_PATTERN = "|".join(
    re.escape(unit)
    for unit in sorted(
        TIME_UNITS,
        key=len,
        reverse=True
    )
)
 
DURATION_PATTERN = (
    rf"(?P<number>{NUMBER_PATTERN})"
    rf"\s*"
    rf"(?P<unit>{UNIT_PATTERN})\b"
)
 
 
# ==========================================
# ENGLISH TEMPORAL PATTERNS
# ==========================================
 
ENGLISH_PATTERNS = [
 
    # 10 minutes ago
    # five seconds ago
    # an hour ago
    re.compile(
        rf"\b{DURATION_PATTERN}"
        rf"\s+ago\b"
    ),
 
    # 10 minutes earlier
    re.compile(
        rf"\b{DURATION_PATTERN}"
        rf"\s+earlier\b"
    ),
 
    # 10 minutes before now
    re.compile(
        rf"\b{DURATION_PATTERN}"
        rf"\s+before\s+now\b"
    ),
 
    # half an hour ago
    re.compile(
        r"\b(?P<number>half)"
        r"\s+(?:an|a)\s+"
        r"(?P<unit>hour)\s+ago\b"
    )
]
 
 
# ==========================================
# FRENCH TEMPORAL PATTERNS
# ==========================================
 
FRENCH_PATTERNS = [
 
    # il y a 10 minutes
    # il y a cinq secondes
    # il y a une heure
    re.compile(
        rf"\bil\s+y\s+a\s+"
        rf"{DURATION_PATTERN}"
    ),
 
    # 10 minutes auparavant
    re.compile(
        rf"\b{DURATION_PATTERN}"
        rf"\s+auparavant\b"
    ),
 
    # il y a une demi-heure
    re.compile(
        r"\bil\s+y\s+a\s+"
        r"(?:une\s+)?"
        r"(?P<number>demi)\s*"
        r"(?P<unit>heure)\b"
    ),
 
    # il y a une heure et demie
    re.compile(
        r"\bil\s+y\s+a\s+"
        r"une\s+heure\s+et\s+demie\b"
    )
]
 
 
# ==========================================
# UNSUPPORTED HISTORICAL EXPRESSIONS
# ==========================================
 
UNSUPPORTED_HISTORY_PATTERN = re.compile(
    r"\b(?:"
    r"ago|earlier|yesterday|"
    r"last\s+(?:night|week|month|year)|"
    r"previously|"
    r"il\s+y\s+a|"
    r"auparavant|hier|"
    r"la\s+semaine\s+derniere"
    r")\b"
)
 
 
# ==========================================
# BUILD TEMPORAL RESULT
# ==========================================
 
def build_temporal_result(
    seconds,
    matched_expression,
    language,
    reference_time=None
):
 
    if (
        not math.isfinite(seconds)
        or seconds <= 0
    ):
 
        return {
            "isHistorical": True,
            "supported": False,
            "reason": "invalid_duration",
            "secondsAgo": None,
            "targetTime": None,
            "matchedExpression": matched_expression,
            "language": language
        }
 
    if seconds > MAX_HISTORY_SECONDS:
 
        return {
            "isHistorical": True,
            "supported": False,
            "reason": "history_limit_exceeded",
            "secondsAgo": seconds,
            "targetTime": None,
            "matchedExpression": matched_expression,
            "language": language
        }
 
    if reference_time is None:
 
        reference_time = datetime.now(
            timezone.utc
        )
 
    elif reference_time.tzinfo is None:
 
        reference_time = reference_time.replace(
            tzinfo=timezone.utc
        )
 
    else:
 
        reference_time = reference_time.astimezone(
            timezone.utc
        )
 
    target_time = reference_time - timedelta(
        seconds=seconds
    )
 
    return {
        "isHistorical": True,
        "supported": True,
        "reason": None,
 
        "secondsAgo": seconds,
 
        "referenceTime": (
            reference_time.isoformat()
            .replace("+00:00", "Z")
        ),
 
        "targetTime": (
            target_time.isoformat()
            .replace("+00:00", "Z")
        ),
 
        "matchedExpression": matched_expression,
 
        "language": language
    }
 
 
# ==========================================
# DETECT HISTORICAL QUESTIONS
# ==========================================
 
def analyze_temporal_question(
    question,
    language="en",
    reference_time=None
):
 
    language = (
        "fr" if language == "fr" else "en"
    )
 
    normalized = normalize_question(question)
 
    current_result = {
        "isHistorical": False,
        "supported": True,
        "reason": None,
        "secondsAgo": None,
        "targetTime": None,
        "matchedExpression": None,
        "language": language
    }
 
    if not normalized:
        return current_result
 
    # Special duration expressions
 
    special_patterns = [
 
        (
            r"\bhalf\s+an\s+hour\s+ago\b",
            1800
        ),
 
        (
            r"\ban?\s+hour\s+and\s+a\s+half\s+ago\b",
            5400
        ),
 
        (
            r"\bil\s+y\s+a\s+(?:une\s+)?"
            r"demi\s+heure\b",
            1800
        ),
 
        (
            r"\bil\s+y\s+a\s+une\s+heure"
            r"\s+et\s+demie\b",
            5400
        )
    ]
 
    for pattern, seconds in special_patterns:
 
        match = re.search(
            pattern,
            normalized
        )
 
        if match:
 
            return build_temporal_result(
                seconds=seconds,
                matched_expression=match.group(0),
                language=language,
                reference_time=reference_time
            )
 
    # Detect compound durations
    # Example: 1 hour and 30 minutes ago
    # Example: il y a 1 heure et 30 minutes
 
    compound_patterns = [
 
        re.compile(
            rf"\b(?P<n1>{NUMBER_PATTERN})"
            rf"\s*(?P<u1>{UNIT_PATTERN})"
            rf"\s+(?:and\s+)?"
            rf"(?P<n2>{NUMBER_PATTERN})"
            rf"\s*(?P<u2>{UNIT_PATTERN})"
            rf"\s+ago\b"
        ),
 
        re.compile(
            rf"\bil\s+y\s+a\s+"
            rf"(?P<n1>{NUMBER_PATTERN})"
            rf"\s*(?P<u1>{UNIT_PATTERN})"
            rf"\s+(?:et\s+)?"
            rf"(?P<n2>{NUMBER_PATTERN})"
            rf"\s*(?P<u2>{UNIT_PATTERN})\b"
        )
    ]
 
    for pattern in compound_patterns:
 
        match = pattern.search(normalized)
 
        if not match:
            continue
 
        first_number = convert_number(
            match.group("n1")
        )
 
        second_number = convert_number(
            match.group("n2")
        )
 
        if (
            first_number is None
            or second_number is None
        ):
            continue
 
        first_unit = TIME_UNITS[
            match.group("u1")
        ]
 
        second_unit = TIME_UNITS[
            match.group("u2")
        ]
 
        seconds = (
            first_number * first_unit
            + second_number * second_unit
        )
 
        return build_temporal_result(
            seconds=seconds,
            matched_expression=match.group(0),
            language=language,
            reference_time=reference_time
        )
 
    # Detect simple durations
 
    patterns = (
        ENGLISH_PATTERNS + FRENCH_PATTERNS
    )
 
    for pattern in patterns:
 
        match = pattern.search(normalized)
 
        if not match:
            continue
 
        # Special patterns without named groups
        # are already handled above.
        if "number" not in match.groupdict():
            continue
 
        number = convert_number(
            match.group("number")
        )
 
        unit = match.group("unit")
 
        if number is None:
            continue
 
        seconds = number * TIME_UNITS[unit]
 
        return build_temporal_result(
            seconds=seconds,
            matched_expression=match.group(0),
            language=language,
            reference_time=reference_time
        )
 
    # Historical question with unsupported duration
 
    unsupported_match = (
        UNSUPPORTED_HISTORY_PATTERN.search(
            normalized
        )
    )
 
    if unsupported_match:
 
        return {
            "isHistorical": True,
            "supported": False,
            "reason": "unsupported_time_expression",
            "secondsAgo": None,
            "targetTime": None,
            "matchedExpression": (
                unsupported_match.group(0)
            ),
            "language": language
        }
 
    # Normal question about the current environment
 
    return current_result
 
 
# ==========================================
# HISTORICAL ERROR MESSAGES
# ==========================================
 
def get_temporal_error_message(
    reason,
    language="en"
):
 
    if language == "fr":
 
        messages = {
 
            "invalid_duration": (
                "La durée demandée n'est pas valide."
            ),
 
            "history_limit_exceeded": (
                "La durée demandée dépasse "
                "la limite de l'historique."
            ),
 
            "unsupported_time_expression": (
                "Veuillez préciser combien de "
                "secondes, minutes ou heures "
                "se sont écoulées."
            ),
 
            "no_matching_frame": (
                "Je n'ai pas trouvé d'image "
                "enregistrée près du moment demandé."
            ),
 
            "historical_retrieval_error": (
                "Je ne peux pas accéder "
                "à l'historique pour le moment."
            ),
 
            "missing_user_context": (
                "Je ne peux pas identifier "
                "votre session pour accéder "
                "à l'historique."
            )
        }
 
        return messages.get(
            reason,
            "Je ne peux pas répondre "
            "à cette question historique."
        )
 
    messages = {
 
        "invalid_duration": (
            "The requested duration is not valid."
        ),
 
        "history_limit_exceeded": (
            "The requested time exceeds "
            "the available history limit."
        ),
 
        "unsupported_time_expression": (
            "Please specify how many seconds, "
            "minutes or hours ago."
        ),
 
        "no_matching_frame": (
            "I could not find a recorded image "
            "close to the requested time."
        ),
 
        "historical_retrieval_error": (
            "I cannot access the historical "
            "information right now."
        ),
 
        "missing_user_context": (
            "I cannot identify your session "
            "to access historical information."
        )
    }
 
    return messages.get(
        reason,
        "I cannot answer this historical question."
    )
 
 
# ==========================================
# STANDALONE TESTS
# ==========================================
 
if __name__ == "__main__":
 
    import json
 
    reference_time = datetime(
        2026, 11, 30,
        18, 10, 0,
        tzinfo=timezone.utc
    )
 
    test_cases = [
 
        (
            "What is in front of me?",
            "en", False, None
        ),
 
        (
            "What was in front of me 10 minutes ago?",
            "en", True, 600
        ),
 
        (
            "What did I see five seconds ago?",
            "en", True, 5
        ),
 
        (
            "What was there an hour ago?",
            "en", True, 3600
        ),
 
        (
            "What did I see half an hour ago?",
            "en", True, 1800
        ),
 
        (
            "What did I see twenty-five minutes ago?",
            "en", True, 1500
        ),
 
        (
            "What was there 1 hour and 30 minutes ago?",
            "en", True, 5400
        ),
 
        (
            "What was in front of me 1.5 hours ago?",
            "en", True, 5400
        ),
 
        (
            "Qu'est-ce qui se trouve devant moi ?",
            "fr", False, None
        ),
 
        (
            "Qu'est-ce qu'il y avait devant moi "
            "il y a 10 minutes ?",
            "fr", True, 600
        ),
 
        (
            "Qu'est-ce que j'ai vu il y a cinq minutes ?",
            "fr", True, 300
        ),
 
        (
            "Qu'est-ce que j'ai vu il y a une heure ?",
            "fr", True, 3600
        ),
 
        (
            "Qu'est-ce que j'ai vu il y a une demi-heure ?",
            "fr", True, 1800
        ),
 
        (
            "Qu'est-ce que j'ai vu il y a "
            "une heure et demie ?",
            "fr", True, 5400
        ),
 
        (
            "What did I see yesterday?",
            "en", True, None
        ),
 
        (
            "What will I see in 10 minutes?",
            "en", False, None
        )
    ]
 
    passed = 0
 
    for question, language, expected_history, expected_seconds in test_cases:
 
        result = analyze_temporal_question(
            question=question,
            language=language,
            reference_time=reference_time
        )
 
        success = (
            result["isHistorical"] == expected_history
            and result["secondsAgo"] == expected_seconds
        )
 
        if success:
            passed += 1
 
        print("\n" + "=" * 50)
 
        print("Question:", question)
 
        print(
            "Test:",
            "PASSED" if success else "FAILED"
        )
 
        print(
            json.dumps(
                result,
                indent=4,
                ensure_ascii=False
            )
        )
 
    print("\n" + "=" * 50)
 
    print(
        f"Tests passed: {passed}/{len(test_cases)}"
    )
 
    raise SystemExit(
        0 if passed == len(test_cases) else 1
    )
 