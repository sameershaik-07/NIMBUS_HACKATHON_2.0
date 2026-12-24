import type { ComponentType } from "react";
import { Route, Routes, useParams } from "react-router-dom";
import { Home } from "./pages/Home";
import { Join } from "./pages/Join";
import { Play } from "./pages/Play";
import { Admin } from "./pages/Admin";
import { AdminRoom } from "./pages/AdminRoom";
import { ProtectionLayer } from "./components/security/ProtectionLayer";

/** Remount a room screen when the code changes: question ids and local answer
 *  state are per-room, and React Router otherwise reuses the component. */
function RoomRoute({ Component }: { Component: ComponentType }) {
  const { roomCode = "" } = useParams();
  return <Component key={roomCode.toUpperCase()} />;
}

export function App() {
  return (
    <>
      <ProtectionLayer />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/join/:roomCode" element={<RoomRoute Component={Join} />} />
        <Route path="/play/:roomCode" element={<RoomRoute Component={Play} />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/admin/room/:roomCode" element={<RoomRoute Component={AdminRoom} />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </>
  );
}
