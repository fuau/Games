import { TICK_DT, TICK_RATE, SNAPSHOT_RATE } from '../shared/constants.js';
import { GameRoom } from './room.js';

export class Matchmaker {
  constructor() {
    this.rooms = new Map(); // roomId -> GameRoom
    this.clientRoom = new Map(); // clientId -> roomId
    this.roomSeq = 1;
    this.simInterval = null;
    this.snapInterval = null;
  }

  start() {
    if (this.simInterval) return;

    this.simInterval = setInterval(() => {
      const now = Date.now();
      for (const [roomId, room] of this.rooms.entries()) {
        if (room.humanCount === 0 && room.emptySince && now - room.emptySince > 15000) {
          this.rooms.delete(roomId);
          continue;
        }
        room.step(TICK_DT);
      }
    }, Math.round(1000 / TICK_RATE));

    this.snapInterval = setInterval(() => {
      for (const room of this.rooms.values()) {
        room.broadcastSnapshot();
      }
    }, Math.round(1000 / SNAPSHOT_RATE));
  }

  stop() {
    if (this.simInterval) clearInterval(this.simInterval);
    if (this.snapInterval) clearInterval(this.snapInterval);
    this.simInterval = null;
    this.snapInterval = null;
  }

  joinQuickPlay(clientId, ws, profile) {
    // Leave existing room if re-joining
    this.leave(clientId);

    // Find the fullest open public room so players match together
    let targetRoom = null;
    let maxHumans = -1;
    for (const room of this.rooms.values()) {
      if (room.canAcceptQuickPlay() && room.humanCount > maxHumans) {
        maxHumans = room.humanCount;
        targetRoom = room;
      }
    }

    if (!targetRoom) {
      const roomId = `arena-${this.roomSeq++}`;
      targetRoom = new GameRoom(roomId);
      this.rooms.set(roomId, targetRoom);
    }

    const tank = targetRoom.addHuman(clientId, ws, profile);
    this.clientRoom.set(clientId, targetRoom.id);
    return { room: targetRoom, tank };
  }

  leave(clientId) {
    const roomId = this.clientRoom.get(clientId);
    if (!roomId) return;
    this.clientRoom.delete(clientId);
    const room = this.rooms.get(roomId);
    if (room) {
      room.removeHuman(clientId);
    }
  }

  handleInput(clientId, input) {
    const roomId = this.clientRoom.get(clientId);
    if (!roomId) return;
    const room = this.rooms.get(roomId);
    if (room) {
      room.updateHumanInput(clientId, input);
    }
  }

  getStats() {
    let onlinePlayers = 0;
    const roomSummaries = [];
    for (const room of this.rooms.values()) {
      onlinePlayers += room.humanCount;
      roomSummaries.push({
        id: room.id,
        humans: room.humanCount,
        tanks: room.tanks.size,
        phase: room.phase,
        timeLeft: Math.ceil(room.timeLeft),
      });
    }
    return {
      onlinePlayers,
      activeRooms: this.rooms.size,
      rooms: roomSummaries,
    };
  }
}
