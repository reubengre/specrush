const { RTCPeerConnection } = require('werift');
module.exports = async function (page) {
  const pcs = {};
  await page.exposeFunction('rpcWebRTC', async (id, method, arg) => {
    const emit = (event, value) =>
      page
        .evaluate(([i, e, v]) => window.bridgeRTC.get(i)?.emit(e, v), [id, event, value])
        .catch(() => {});
    function bind(dc) {
      pcs[id].dc = dc;
      dc.onopen = () => emit('open');
      dc.onclose = () => emit('close');
      dc.onmessage = ({ data }) => emit('message', Buffer.from(data).toString('base64'));
    }
    if (method === 'create') {
      let pc = (pcs[id] = new RTCPeerConnection({
        iceUseIpv4: false,
        iceUseIpv6: false,
        iceAdditionalHostAddresses: ['127.0.0.1'],
        iceServers: [{ urls: 'stun:127.0.0.1:3481' }],
      }));
      pc.ondatachannel = ({ channel }) => {
        bind(channel);
        emit('datachannel');
      };
      pc.oniceconnectionstatechange = () => emit('iceconnectionstatechange', pc.iceConnectionState);
      return;
    }
    const pc = pcs[id];
    if (method === 'createDataChannel') {
      bind(pc.createDataChannel(arg, { ordered: true }));
      return;
    }
    if (method === 'send') {
      pc.dc.send(Buffer.from(arg, 'base64'));
      return;
    }
    if (method === 'setLocalDescription') {
      await pc.setLocalDescription(arg);
      return pc.localDescription.sdp;
    }
    if (method === 'close') {
      pc.dc?.close();
      await pc.close();
      return;
    }
    if (method === 'createOffer' || method === 'createAnswer') {
      const s = await pc[method]();
      return { type: s.type, sdp: s.sdp };
    }
    if (method === 'setRemoteDescription') {
      await pc.setRemoteDescription(arg);
      return;
    }
  });
  page.on('close', () => Object.values(pcs).forEach((pc) => pc.close()));
  await page.addInitScript(() => {
    window.enableRTC = () => {
      if (window.bridgeRTC) return;
      const Original = window.RTCPeerConnection;
      const bridge = (window.bridgeRTC = new Map());
      window.RTCPeerConnection = class {
        constructor(opts) {
          if (!opts?.localTest) return new Original(opts);
          this.id = bridge.size;
          bridge.set(this.id, this);
          this.call = (method, arg) => window.rpcWebRTC(this.id, method, arg);
          this.call('create');
          this.dc = new EventTarget();
          this.dc.send = (data) => this.call('send', btoa(String.fromCharCode(...new Uint8Array(data))));
          this.dc.close = () => this.close();
          this.dc.bufferedAmount = 0;
          this.dc.readyState = 'connecting';
        }
        emit(ev, v) {
          if (ev === 'datachannel') this.ondatachannel?.({ channel: this.dc });
          if (ev === 'iceconnectionstatechange') {
            this.iceConnectionState = v;
            this.oniceconnectionstatechange?.();
          }
          if (ev === 'open') {
            this.dc.readyState = 'open';
            this.dc.onopen?.();
          }
          if (ev === 'close') {
            this.dc.readyState = 'closed';
            this.dc.onclose?.();
          }
          if (ev === 'message')
            this.dc.dispatchEvent(
              new MessageEvent('message', {
                data: Uint8Array.from(atob(v), (c) => c.charCodeAt(0)).buffer,
              }),
            );
        }
        createDataChannel(label) {
          this.call('createDataChannel', label);
          return this.dc;
        }
        createOffer() {
          return this.call('createOffer');
        }
        createAnswer() {
          return this.call('createAnswer');
        }
        async setLocalDescription(d) {
          d.sdp = await this.call('setLocalDescription', d);
        }
        setRemoteDescription(d) {
          return this.call('setRemoteDescription', d);
        }
        close() {
          this.signalingState = 'closed';
          this.call('close');
        }
      };
    };
  });
};
