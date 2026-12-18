from pyspark.sql import Column, functions as F


def inventory_reject_reason() -> Column:
    return (
        F.when(
            F.col("event_id").isNull() | (F.trim("event_id") == ""),
            "MISSING_EVENT_ID",
        )
        .when(
            F.col("warehouse_id").isNull() | (F.trim("warehouse_id") == ""),
            "MISSING_WAREHOUSE_ID",
        )
        .when(
            F.col("capacity").isNull() | (F.col("capacity") <= 0),
            "INVALID_CAPACITY",
        )
        .when(
            F.col("stock").isNull() | (F.col("stock") < 0),
            "INVALID_STOCK",
        )
    )
