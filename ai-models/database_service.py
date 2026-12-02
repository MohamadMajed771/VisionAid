
import os
import math
import json
import mysql.connector
from pathlib import Path
from dotenv import load_dotenv

from datetime import datetime, timedelta, timezone


# ==========================================
# DATABASE CONFIGURATION
# ==========================================

load_dotenv(Path(__file__).resolve().with_name(".env"))

MAX_TIME_DIFFERENCE_SECONDS = 30


# ==========================================
# DATABASE CONNECTION
# ==========================================

def get_database_connection():

    required_variables = (
        "VISIONAID_DB_HOST",
        "VISIONAID_DB_PORT",
        "VISIONAID_DB_NAME",
        "VISIONAID_DB_USER",
        "VISIONAID_DB_PASSWORD",
    )
    missing_variables = [
        name for name in required_variables
        if os.getenv(name) is None
    ]

    if missing_variables:
        raise RuntimeError(
            "Database configuration is missing required environment "
            "variables: " + ", ".join(missing_variables)
        )

    try:
        port = int(os.environ["VISIONAID_DB_PORT"])
    except ValueError as error:
        raise RuntimeError(
            "VISIONAID_DB_PORT must be an integer."
        ) from error

    return mysql.connector.connect(
        host=os.environ["VISIONAID_DB_HOST"],
        port=port,
        database=os.environ["VISIONAID_DB_NAME"],
        user=os.environ["VISIONAID_DB_USER"],
        password=os.environ["VISIONAID_DB_PASSWORD"],
        connection_timeout=5,
        autocommit=False,
        time_zone="+00:00"
    )
 
 
# ==========================================
# UTC TIMESTAMP CONVERSION
# ==========================================
 
def normalize_utc_datetime(value):
 
    if not isinstance(value, datetime):
        raise ValueError("Expected a datetime object.")
 
    if value.tzinfo is not None:
        value = value.astimezone(timezone.utc)
 
    # MySQL DATETIME stores UTC without timezone information
    return value.replace(tzinfo=None)
 
 
def format_utc_datetime(value):
 
    if value is None:
        return None
 
    value = normalize_utc_datetime(value)
 
    return value.isoformat() + "Z"
 
 
# ==========================================
# CALCULATE HISTORICAL TIMESTAMP
# ==========================================
 
def calculate_target_timestamp(
    seconds_ago,
    reference_time=None
):
 
    seconds_ago = float(seconds_ago)
 
    if not math.isfinite(seconds_ago) or seconds_ago <= 0:
        raise ValueError(
            "seconds_ago must be a positive finite number."
        )
 
    if reference_time is None:
        reference_time = datetime.now(timezone.utc)
 
    reference_time = normalize_utc_datetime(
        reference_time
    )
 
    return reference_time - timedelta(
        seconds=seconds_ago
    )
 
 
# ==========================================
# RETRIEVE DETECTED OBJECTS
# ==========================================
 
def get_detected_objects(cursor, analyzed_frame_id):
 
    query = """
        SELECT
            Label AS label,
            Confidence AS confidence,
            Depth AS depth,
            X1 AS x1,
            Y1 AS y1,
            X2 AS x2,
            Y2 AS y2
        FROM DETECTED_OBJECTS
        WHERE AnalyzedFrameId = %s
        ORDER BY Confidence DESC
    """
 
    cursor.execute(
        query,
        (analyzed_frame_id,)
    )
 
    rows = cursor.fetchall()
 
    detected_objects = []
 
    for row in rows:
 
        detected_objects.append({
            "label": row["label"],
 
            "confidence": (
                float(row["confidence"])
                if row["confidence"] is not None
                else None
            ),
 
            "depth": (
                float(row["depth"])
                if row["depth"] is not None
                else None
            ),
 
            "depthUnit": "meters",
 
            "x1": (
                float(row["x1"])
                if row["x1"] is not None
                else None
            ),
 
            "y1": (
                float(row["y1"])
                if row["y1"] is not None
                else None
            ),
 
            "x2": (
                float(row["x2"])
                if row["x2"] is not None
                else None
            ),
 
            "y2": (
                float(row["y2"])
                if row["y2"] is not None
                else None
            )
        })
 
    return detected_objects
 
 
# ==========================================
# RETRIEVE OCR RESULTS
# ==========================================
 
def get_ocr_results(cursor, analyzed_frame_id):
 
    query = """
        SELECT
            ExtractedText AS extractedText,
            Confidence AS confidence
        FROM OCR_RESULTS
        WHERE AnalyzedFrameId = %s
        ORDER BY Confidence DESC
    """
 
    cursor.execute(
        query,
        (analyzed_frame_id,)
    )
 
    rows = cursor.fetchall()
 
    ocr_results = []
 
    for row in rows:
 
        ocr_results.append({
            "extractedText": row["extractedText"],
 
            "confidence": (
                float(row["confidence"])
                if row["confidence"] is not None
                else None
            )
        })
 
    return ocr_results
 
 
# ==========================================
# RETRIEVE CLOSEST HISTORICAL FRAME
# ==========================================
 
def get_historical_frame(
    session_id,
    seconds_ago,
    reference_time=None,
    max_difference_seconds=MAX_TIME_DIFFERENCE_SECONDS
):
 
    connection = None
    cursor = None
 
    try:
 
        # Validate session
        session_id = int(session_id)
 
        if session_id <= 0:
            raise ValueError(
                "Invalid session ID."
            )
 
        max_difference_seconds = float(
            max_difference_seconds
        )
 
        if (
            not math.isfinite(max_difference_seconds)
            or max_difference_seconds < 0
        ):
            raise ValueError(
                "Invalid maximum time difference."
            )
 
        # Calculate reference and target timestamps
        if reference_time is None:
            reference_time = datetime.now(timezone.utc)
 
        reference_time = normalize_utc_datetime(
            reference_time
        )
 
        target_time = calculate_target_timestamp(
            seconds_ago,
            reference_time
        )
 
        # Define the allowed search interval
        minimum_time = target_time - timedelta(
            seconds=max_difference_seconds
        )
 
        maximum_time = min(
            target_time + timedelta(
                seconds=max_difference_seconds
            ),
            reference_time
        )
 
        print("\n===================================")
        print("HISTORICAL FRAME RETRIEVAL")
        print("===================================")
 
        print("Session ID:", session_id)
        print("Seconds ago:", seconds_ago)
        print("Reference time:", reference_time)
        print("Target time:", target_time)
 
        # Connect to database
        connection = get_database_connection()
 
        connection.start_transaction(
            readonly=True
        )
 
        cursor = connection.cursor(
            dictionary=True
        )
 
        # Find the analyzed frame closest to the target
        query = """
            SELECT
                f.FrameId AS frameId,
                f.SessionId AS sessionId,
                f.ImagePath AS imagePath,
                f.CapturedAt AS capturedAt,
 
                af.AnalyzedFrameId AS analyzedFrameId,
                af.AnalyzedAt AS analyzedAt,
                af.AnalyzedImagePath AS analyzedImagePath,
                af.JsonFilePath AS jsonFilePath,
 
                ABS(
                    TIMESTAMPDIFF(
                        MICROSECOND,
                        f.CapturedAt,
                        %s
                    )
                ) / 1000000.0 AS timeDifferenceSeconds
 
            FROM FRAMES f
 
            INNER JOIN ANALYZED_FRAMES af
                ON f.FrameId = af.FrameId

            WHERE f.SessionId = %s
                AND f.CapturedAt >= %s
                AND f.CapturedAt <= %s
 
            ORDER BY
                timeDifferenceSeconds ASC,
                f.CapturedAt ASC,
                af.AnalyzedAt DESC,
                af.AnalyzedFrameId DESC
 
            LIMIT 1
        """
 
        cursor.execute(
            query,
            (
                target_time,
                session_id,
                minimum_time,
                maximum_time
            )
        )
 
        frame = cursor.fetchone()
 
        # No historical frame available
        if frame is None:
 
            print(
                "No historical frame found "
                "within the allowed time interval."
            )
 
            return {
                "found": False,
                "reason": "no_matching_frame",
                "targetTime": format_utc_datetime(
                    target_time
                ),
                "detectedObjects": [],
                "ocrResults": []
            }
 
        # Retrieve historical analysis
        analyzed_frame_id = frame["analyzedFrameId"]
 
        detected_objects = get_detected_objects(
            cursor,
            analyzed_frame_id
        )
 
        ocr_results = get_ocr_results(
            cursor,
            analyzed_frame_id
        )
 
        # Calculate actual age of the retrieved frame
        captured_at = normalize_utc_datetime(
            frame["capturedAt"]
        )
 
        actual_seconds_ago = (
            reference_time - captured_at
        ).total_seconds()
 
        # Prepare historical result
        result = {
            "found": True,
 
            "sessionId": frame["sessionId"],
 
            "frameId": frame["frameId"],
 
            "analyzedFrameId": analyzed_frame_id,
 
            "requestedSecondsAgo": float(seconds_ago),
 
            "actualSecondsAgo": round(
                actual_seconds_ago,
                3
            ),
 
            "targetTime": format_utc_datetime(
                target_time
            ),
 
            "capturedAt": format_utc_datetime(
                frame["capturedAt"]
            ),
 
            "analyzedAt": format_utc_datetime(
                frame["analyzedAt"]
            ),
 
            "timeDifferenceSeconds": round(
                float(frame["timeDifferenceSeconds"]),
                3
            ),
 
            "imagePath": frame["imagePath"],
 
            "analyzedImagePath": frame[
                "analyzedImagePath"
            ],
 
            "jsonFilePath": frame["jsonFilePath"],
 
            "detectedObjects": detected_objects,
 
            "ocrResults": ocr_results
        }
 
        print("\nHistorical frame found!")
 
        print("Frame ID:", result["frameId"])
 
        print(
            "Analyzed frame ID:",
            result["analyzedFrameId"]
        )
 
        print(
            "Captured at:",
            result["capturedAt"]
        )
 
        print(
            "Time difference:",
            result["timeDifferenceSeconds"],
            "seconds"
        )
 
        print(
            "Detected objects:",
            len(detected_objects)
        )
 
        print(
            "OCR results:",
            len(ocr_results)
        )
 
        return result
 
    except (
        mysql.connector.Error,
        RuntimeError,
        ValueError,
        TypeError,
        OverflowError
    ) as error:
 
        print(
            "\nHistorical retrieval error:",
            error
        )
 
        return {
            "found": False,
            "reason": "historical_retrieval_error",
            "detectedObjects": [],
            "ocrResults": []
        }
 
    finally:
 
        if cursor is not None:
            cursor.close()
 
        if connection is not None:
 
            try:
                connection.rollback()
            finally:
                connection.close()
 
 
# ==========================================
# TEST DATABASE CONNECTION
# ==========================================
 
def test_database_connection():
 
    connection = None
    cursor = None
 
    try:
 
        connection = get_database_connection()
 
        connection.start_transaction(
            readonly=True
        )
 
        cursor = connection.cursor()
 
        print("\n===================================")
        print("VISIONAID DATABASE CONNECTION")
        print("===================================")
 
        print("Connected successfully to MySQL!")
        print("Host:", os.environ["VISIONAID_DB_HOST"])
        print("Port:", os.environ["VISIONAID_DB_PORT"])
        print("Database:", os.environ["VISIONAID_DB_NAME"])
 
        # Retrieve available tables
        cursor.execute("SHOW TABLES")
 
        tables = [
            row[0].upper()
            for row in cursor.fetchall()
        ]
 
        print("\nAvailable tables:")
 
        for table in tables:
            print("-", table)
 
        required_tables = {
            "USERS",
            "STREAM_SESSIONS",
            "FRAMES",
            "ANALYZED_FRAMES",
            "DETECTED_OBJECTS",
            "OCR_RESULTS"
        }
 
        missing_tables = required_tables - set(tables)
 
        if missing_tables:
 
            print("\nMissing required tables:")
 
            for table in sorted(missing_tables):
                print("-", table)
 
            return False
 
        print("\nAll required tables are available.")
 
        # Count stored records
        cursor.execute(
            "SELECT COUNT(*) FROM FRAMES"
        )
 
        total_frames = cursor.fetchone()[0]
 
        cursor.execute(
            "SELECT COUNT(*) FROM ANALYZED_FRAMES"
        )
 
        total_analyzed_frames = cursor.fetchone()[0]
 
        cursor.execute(
            "SELECT COUNT(*) FROM DETECTED_OBJECTS"
        )
 
        total_objects = cursor.fetchone()[0]
 
        cursor.execute(
            "SELECT COUNT(*) FROM OCR_RESULTS"
        )
 
        total_ocr_results = cursor.fetchone()[0]
 
        print("\n===================================")
        print("DATABASE STATISTICS")
        print("===================================")
 
        print("Total stored frames:", total_frames)
 
        print(
            "Total analyzed frames:",
            total_analyzed_frames
        )
 
        print(
            "Total detected objects:",
            total_objects
        )
 
        print(
            "Total OCR results:",
            total_ocr_results
        )
 
        if total_analyzed_frames == 0:
 
            print(
                "\nWarning: No historical "
                "analyzed frames available."
            )
 
        print("\nDatabase test completed successfully.")
 
        return True
 
    except (
        mysql.connector.Error,
        RuntimeError
    ) as error:
 
        print("\nDatabase error:", error)
 
        return False
 
    finally:
 
        if cursor is not None:
            cursor.close()
 
        if connection is not None:
 
            try:
                connection.rollback()
            finally:
                connection.close()
 
        print("\nDatabase connection closed.")
 
 
# ==========================================
# STANDALONE TEST
# ==========================================
 
if __name__ == "__main__":
 
  
 
    success = test_database_connection()
 
    if not success:
        raise SystemExit(1)
 
    run_historical_test = input(
        "\nTest historical frame retrieval? (y/n): "
    ).strip().lower()
 
    if run_historical_test == "y":
 
        try:
 
            session_id = int(
                input("Enter session ID: ")
            )
 
            seconds_ago = float(
                input("Enter number of seconds ago: ")
            )
 
            result = get_historical_frame(
                session_id=session_id,
                seconds_ago=seconds_ago
            )
 
            print("\n===================================")
            print("HISTORICAL RESULT JSON")
            print("===================================")
 
            print(
                json.dumps(
                    result,
                    indent=4,
                    ensure_ascii=False
                )
            )
 
        except ValueError as error:
 
            print("Invalid input:", error)
 