import React, { useEffect, useState } from "react";
import type { RoomSnapshot, SessionIdentity } from "@mabar-puzzle/core";
import {
  clearTabSession,
  joinRoom,
  loadTabSession,
  saveTabSession,
  type RoomJoinResult,
} from "./lib/api";
import { Lobby } from "./components/Lobby";
import { GameRoom } from "./components/GameRoom";

function getRoomCodeFromUrl(): string {
  const params = new URLSearchParams(window.location.search);
  return (params.get("room") || "").trim().toUpperCase();
}

function setUrlRoomCode(code: string | null) {
  const url = new URL(window.location.href);
  if (code) {
    url.searchParams.set("room", code);
  } else {
    url.searchParams.delete("room");
  }
  window.history.replaceState({}, "", url.toString());
}

export const App: React.FC = () => {
  const [urlRoomCode] = useState<string>(() => getRoomCodeFromUrl());
  const [session, setSession] = useState<SessionIdentity | null>(null);
  const [initialRoomState, setInitialRoomState] = useState<RoomSnapshot | null>(
    null
  );
  const [booting, setBooting] = useState<boolean>(true);
  const [notice, setNotice] = useState<string | null>(null);

  // Attempt tab-isolated auto-reconnect if this tab already joined this room
  useEffect(() => {
    let cancelled = false;
    const saved = loadTabSession(urlRoomCode || undefined);

    if (!saved || (urlRoomCode && saved.roomCode !== urlRoomCode)) {
      setBooting(false);
      return;
    }

    joinRoom(saved.roomCode, saved.name, saved.token)
      .then((res) => {
        if (cancelled) return;
        const identity: SessionIdentity = {
          roomCode: res.room_code,
          playerId: res.player_id,
          token: res.token,
          name: saved.name,
        };
        saveTabSession(identity);
        setUrlRoomCode(res.room_code);
        setSession(identity);
        setInitialRoomState(res.state);
      })
      .catch(() => {
        if (!cancelled) {
          clearTabSession(saved.roomCode);
        }
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });

    return () => {
      cancelled = true;
    };
  }, [urlRoomCode]);

  const handleEnteredRoom = (res: RoomJoinResult, nickname: string) => {
    const identity: SessionIdentity = {
      roomCode: res.room_code,
      playerId: res.player_id,
      token: res.token,
      name: nickname,
    };
    saveTabSession(identity);
    setUrlRoomCode(res.room_code);
    setNotice(null);
    setSession(identity);
    setInitialRoomState(res.state);
  };

  const handleLeave = (reason?: string) => {
    if (session) {
      clearTabSession(session.roomCode);
    }
    setUrlRoomCode(null);
    setSession(null);
    setInitialRoomState(null);
    if (reason) setNotice(reason);
  };

  if (booting) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-slate-950 text-sm font-medium text-slate-400">
        Menyambung kembali ke room...
      </div>
    );
  }

  if (session && initialRoomState) {
    return (
      <GameRoom
        session={session}
        initialState={initialRoomState}
        onLeave={handleLeave}
      />
    );
  }

  return (
    <div className="relative">
      {notice && (
        <div className="fixed top-4 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-amber-500/40 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-amber-200 shadow-2xl">
          {notice}
        </div>
      )}
      <Lobby initialRoomCode={urlRoomCode} onEnteredRoom={handleEnteredRoom} />
    </div>
  );
};

export default App;
