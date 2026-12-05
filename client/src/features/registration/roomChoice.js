/** Find a chosen room in the hostel listing and describe it like a room QR code would. */
export function roomSummaryFor(hostel, blocks, { blockCode, roomNumber }) {
  for (const block of blocks) {
    if (block.code !== blockCode) continue;
    for (const floor of block.floors) {
      const room = floor.rooms.find((candidate) => candidate.roomNumber === roomNumber);
      if (room) {
        return {
          hostel,
          block: { name: block.name, code: block.code },
          floor: { number: floor.number, label: floor.label },
          roomNumber: room.roomNumber,
          isFull: room.isFull,
        };
      }
    }
  }
  return null;
}
