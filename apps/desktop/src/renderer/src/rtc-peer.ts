import type { Pointing } from "../../shared/bridge.ts";
import type { LiveQuality } from "./live-screen.ts";
import { readPointer } from "./remote.ts";
import type { Peer, PeerCandidate, PeerEvents, PeerState } from "./screen-peer.ts";

const rtcConfig: RTCConfiguration = { iceServers: [], bundlePolicy: "max-bundle" };

const sendLimits = { bitrate: 6_000_000, fps: 30 } as const;

const states: Readonly<Record<RTCPeerConnectionState, PeerState>> = {
  new: "connecting",
  connecting: "connecting",
  connected: "connected",
  disconnected: "unsteady",
  failed: "lost",
  closed: "closed",
};

export const captureOptions: DisplayMediaStreamOptions = {
  video: { frameRate: { ideal: sendLimits.fps, max: sendLimits.fps }, width: { max: 1920 }, height: { max: 1080 } },
  audio: false,
};

function inboundQuality(report: RTCStatsReport): LiveQuality | null {
  for (const entry of report.values()) {
    const stats = entry as RTCInboundRtpStreamStats;
    if (stats.type === "inbound-rtp" && stats.kind === "video" && stats.frameWidth !== undefined && stats.frameHeight !== undefined) {
      return { width: stats.frameWidth, height: stats.frameHeight, fps: Math.round(stats.framesPerSecond ?? 0) };
    }
  }
  return null;
}

function connect(events: PeerEvents<MediaStream>, prepare: (connection: RTCPeerConnection) => void): Peer {
  const connection = new RTCPeerConnection(rtcConfig);
  const waiting: PeerCandidate[] = [];
  let described = false;

  connection.onicecandidate = ({ candidate }) => {
    if (candidate !== null && candidate.candidate !== "") {
      events.candidate({ candidate: candidate.candidate, sdpMid: candidate.sdpMid, sdpMLineIndex: candidate.sdpMLineIndex });
    }
  };
  connection.onconnectionstatechange = () => events.state(states[connection.connectionState]);
  connection.ontrack = ({ streams, track }) => events.stream(streams[0] ?? new MediaStream([track]));
  prepare(connection);

  async function remote(description: RTCSessionDescriptionInit): Promise<void> {
    await connection.setRemoteDescription(description);
    described = true;
    for (const candidate of waiting.splice(0)) {
      await connection.addIceCandidate(candidate).catch(() => undefined);
    }
  }

  async function local(made: RTCSessionDescriptionInit): Promise<string> {
    await connection.setLocalDescription(made);
    return connection.localDescription?.sdp ?? made.sdp ?? "";
  }

  return {
    offer: async () => local(await connection.createOffer()),
    answer: async (offer) => {
      await remote({ type: "offer", sdp: offer });
      return local(await connection.createAnswer());
    },
    accept: (answer) => remote({ type: "answer", sdp: answer }),
    add: async (candidate) => {
      if (!described) {
        waiting.push(candidate);
        return;
      }
      await connection.addIceCandidate(candidate);
    },
    quality: async () => inboundQuality(await connection.getStats()),
    close: () => connection.close(),
  };
}

const pointerLabel = "pointer";
const pointerChannels = new Set<RTCDataChannel>();
const pointerListeners = new Set<(pointing: Pointing | null) => void>();

function tellPointer(pointing: Pointing | null): void {
  for (const listener of pointerListeners) {
    listener(pointing);
  }
}

export function sharePointer(pointing: Pointing | null): void {
  const message = JSON.stringify(pointing);
  for (const channel of pointerChannels) {
    if (channel.readyState === "open") {
      channel.send(message);
    } else if (channel.readyState === "closed") {
      pointerChannels.delete(channel);
    }
  }
}

export function onPointer(listener: (pointing: Pointing | null) => void): () => void {
  pointerListeners.add(listener);
  return () => {
    pointerListeners.delete(listener);
  };
}

export function sendingPeer(stream: MediaStream, events: PeerEvents<MediaStream>): Peer {
  return connect(events, (connection) => {
    const pointer = connection.createDataChannel(pointerLabel, { ordered: false, maxRetransmits: 0 });
    pointerChannels.add(pointer);
    pointer.addEventListener("close", () => pointerChannels.delete(pointer), { once: true });
    for (const track of stream.getVideoTracks()) {
      track.contentHint = "detail";
      connection.addTransceiver(track, {
        direction: "sendonly",
        streams: [stream],
        sendEncodings: [{ maxBitrate: sendLimits.bitrate, maxFramerate: sendLimits.fps }],
      });
    }
  });
}

export function receivingPeer(events: PeerEvents<MediaStream>): Peer {
  return connect(events, (connection) => {
    connection.ondatachannel = ({ channel }) => {
      if (channel.label !== pointerLabel) {
        return;
      }
      channel.onmessage = ({ data }) => tellPointer(readPointer(data));
      channel.addEventListener("close", () => tellPointer(null), { once: true });
    };
  });
}

export function laterWithTimers(run: () => void, ms: number): () => void {
  const timer = window.setTimeout(run, ms);
  return () => window.clearTimeout(timer);
}
