import BoardApp from "@/components/BoardApp";
import { getArchivedCards, getBoard, listBoards } from "@/lib/db";
import { CARD_PAGE_SIZE } from "@/lib/constants";

export const dynamic = "force-dynamic";

export default async function Home() {
  const boards = listBoards();
  const board = boards.length > 0 ? getBoard(boards[0].id, { cardLimit: CARD_PAGE_SIZE }) : null;
  const archived = board ? getArchivedCards(board.id) : [];

  return <BoardApp initialBoards={boards} initialBoard={board} initialArchived={archived} />;
}
