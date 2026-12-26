"""Persistence for the decisions people make on purchase plans."""

from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import (
    Column,
    DateTime,
    Integer,
    MetaData,
    String,
    Table,
    create_engine,
    delete,
    insert,
    select,
)
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.pool import StaticPool

metadata = MetaData()
decisions = Table(
    "decisions",
    metadata,
    Column("id", String(120), primary_key=True),
    Column("product_id", String(60), nullable=False),
    Column("supplier_id", String(60), nullable=False),
    Column("quantity", Integer, nullable=False),
    Column("cost", Integer, nullable=False),
    Column("status", String(20), nullable=False),
    Column("decided_at", DateTime, nullable=False),
)


@dataclass(frozen=True, slots=True)
class Decision:
    id: str
    product_id: str
    supplier_id: str
    quantity: int
    cost: int
    status: str
    decided_at: datetime


class DecisionStore:
    def __init__(self, url: str) -> None:
        memory = url in {"sqlite://", "sqlite:///:memory:"}
        options = (
            {"poolclass": StaticPool, "connect_args": {"check_same_thread": False}}
            if memory
            else {}
        )
        self._engine = create_engine(url, **options)

    def prepare(self) -> None:
        metadata.create_all(self._engine)

    def close(self) -> None:
        self._engine.dispose()

    def is_available(self) -> bool:
        try:
            with self._engine.connect() as connection:
                connection.execute(select(decisions.c.id).limit(1))
        except SQLAlchemyError:
            return False
        return True

    def all(self) -> list[Decision]:
        with self._engine.connect() as connection:
            rows = connection.execute(select(decisions).order_by(decisions.c.decided_at.desc()))
            return [
                Decision(**{**row, "decided_at": row["decided_at"].replace(tzinfo=UTC)})
                for row in rows.mappings()
            ]

    def save(
        self, *, id: str, product_id: str, supplier_id: str, quantity: int, cost: int, status: str
    ) -> Decision:
        decision = Decision(id, product_id, supplier_id, quantity, cost, status, datetime.now(UTC))
        with self._engine.begin() as connection:
            connection.execute(delete(decisions).where(decisions.c.id == id))
            connection.execute(
                insert(decisions).values(
                    id=id,
                    product_id=product_id,
                    supplier_id=supplier_id,
                    quantity=quantity,
                    cost=cost,
                    status=status,
                    decided_at=decision.decided_at.replace(tzinfo=None),
                )
            )
        return decision

    def remove(self, id: str) -> bool:
        with self._engine.begin() as connection:
            result = connection.execute(delete(decisions).where(decisions.c.id == id))
            return result.rowcount > 0
