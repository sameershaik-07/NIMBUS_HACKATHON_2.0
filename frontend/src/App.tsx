import { Route, Routes } from "react-router-dom";
import { Home } from "./pages/Home";
import { Join } from "./pages/Join";
import { Play } from "./pages/Play";
import { Admin } from "./pages/Admin";
import { AdminRoom } from "./pages/AdminRoom";

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/join/:roomCode" element={<Join />} />
      <Route path="/play/:roomCode" element={<Play />} />
      <Route path="/admin" element={<Admin />} />
      <Route path="/admin/room/:roomCode" element={<AdminRoom />} />
      <Route path="*" element={<Home />} />
    </Routes>
  );
}
