"use client";

import { useParams } from "next/navigation";
import { Room } from "@/components/Room";

export default function RoomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  return <Room roomId={roomId} />;
}
