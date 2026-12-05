"""
Authenticated, role-aware WebSocket broadcast hub for ChargeSync live updates.
Enforces JWT authentication on connect and prevents broadcasting private
session/billing data to unauthorized users.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Set

import jwt
from fastapi import WebSocket

from app.config import JWT_ALGORITHM, JWT_SECRET


@dataclass(eq=False)
class ClientConn:
    ws: WebSocket
    user_id: int
    role: str


class LiveEventHub:
    def __init__(self) -> None:
        self._clients: Set[ClientConn] = set()

    async def authenticate_and_connect(self, ws: WebSocket, token: Optional[str]) -> Optional[ClientConn]:
        if not token:
            await ws.close(code=4401, reason="Authentication token required")
            return None
        try:
            payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
            uid = int(payload["user_id"])
            role = str(payload.get("role", "EV_USER"))
        except Exception:
            await ws.close(code=4401, reason="Invalid or expired token")
            return None

        await ws.accept()
        client = ClientConn(ws=ws, user_id=uid, role=role)
        self._clients.add(client)
        return client

    def disconnect(self, client: Optional[ClientConn]) -> None:
        if client is not None:
            self._clients.discard(client)

    async def broadcast(
        self,
        event_type: str,
        payload: Optional[Dict[str, Any]] = None,
        *,
        target_user_id: Optional[int] = None,
        operator_only: bool = False,
    ) -> None:
        if not self._clients:
            return
        msg = {
            "event": event_type,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "payload": payload or {},
        }
        dead = []
        for c in list(self._clients):
            if operator_only and c.role != "OPERATOR":
                continue
            if target_user_id is not None and c.role != "OPERATOR" and c.user_id != target_user_id:
                continue
            try:
                await c.ws.send_json(msg)
            except Exception:
                dead.append(c)
        for c in dead:
            self._clients.discard(c)

    def broadcast_sync(
        self,
        event_type: str,
        payload: Optional[Dict[str, Any]] = None,
        *,
        target_user_id: Optional[int] = None,
        operator_only: bool = False,
    ) -> None:
        if not self._clients:
            return
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(
                self.broadcast(
                    event_type,
                    payload,
                    target_user_id=target_user_id,
                    operator_only=operator_only,
                )
            )
        except RuntimeError:
            pass


hub = LiveEventHub()
