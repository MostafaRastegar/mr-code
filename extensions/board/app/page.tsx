import BoardApp from "@/components/BoardApp";
import { getArchivedCards, getBoard, listBoards } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Home() {
  const boards = listBoards();
  const board = boards.length > 0 ? getBoard(boards[0].id) : null;
  const archived = board ? getArchivedCards(board.id) : [];

  return <BoardApp initialBoards={boards} initialBoard={board} initialArchived={archived} />;
}
