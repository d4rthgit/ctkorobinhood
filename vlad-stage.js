class VladStage extends HTMLElement {
  static get observedAttributes() { return ['src']; }
  _startWatchdog() {
    if (this._worker) return; // one worker per element, lives forever
    try {
      const blob = new Blob(['setInterval(function(){postMessage(0)},50);'], { type: 'text/javascript' });
      this._worker = new Worker(URL.createObjectURL(blob));
      this._worker.onmessage = () => {
        if (this.isConnected && this._tick && performance.now() - (this._lastTick || 0) > 45) this._tick();
      };
    } catch (e) { console.warn('vlad-stage: worker heartbeat unavailable', e); }
  }
  connectedCallback() {
    if (this._started) {
      this._startWatchdog();
      if (this._tick) this._tick();
      return;
    }
    this._started = true;
    this.style.display = 'block';
    this.style.width = '100%';
    this.style.height = '100%';
    this._init().catch(e => console.error('vlad-stage:', e));
  }
  disconnectedCallback() {} // no-op: watchdog's isConnected guard idles a removed element; cancelling here loses the remount race
  attributeChangedCallback(name, oldV, newV) {
    if (name === 'src' && oldV && newV && oldV !== newV && this._ready) this._load(newV);
  }
  async _init() {
    const THREE = this._THREE = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/+esm');
    const { GLTFLoader } = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js/+esm');
    const { RoomEnvironment } = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/environments/RoomEnvironment.js/+esm');
    this._loader = new GLTFLoader();

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this._renderer = renderer;
    renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;';
    this.appendChild(renderer.domElement);

    const scene = this._scene = new THREE.Scene();
    const camera = this._camera = new THREE.PerspectiveCamera(38, 1, 0.01, 1000);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    const key = new THREE.DirectionalLight(0xffffff, 2.0);
    key.position.set(2, 4, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x7ce8ff, 1.2);
    rim.position.set(-3, 2, -4);
    scene.add(rim);

    const resize = () => {
      const w = this.clientWidth || 1, h = this.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(this);
    resize();

    const clock = new THREE.Clock();
    const tick = this._tick = () => {
      this._lastTick = performance.now();
      requestAnimationFrame(tick); // best-effort; the worker heartbeat guarantees liveness regardless
      if (this._mixer) this._mixer.update(Math.min(clock.getDelta(), 0.1));
      renderer.render(scene, camera);
    };
    tick();
    this._startWatchdog();

    this._ready = true;
    await this._load(this.getAttribute('src') || 'uploads/vlad%20jab-87f25fa7.glb');
  }
  async _load(src) {
    const THREE = this._THREE;
    const token = this._loadToken = (this._loadToken || 0) + 1;
    const gltf = await this._loader.loadAsync(src);
    if (token !== this._loadToken) return; // stale load
    if (this._model) { this._scene.remove(this._model); }
    const model = this._model = gltf.scene;
    model.traverse(o => {
      if (o.isMesh && o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => {
          m.transparent = false;
          m.depthWrite = true;
          m.alphaTest = 0.5;
          m.side = THREE.FrontSide;
          m.needsUpdate = true;
        });
        o.frustumCulled = false;
      }
    });
    this._scene.add(model);

    const mixer = this._mixer = new THREE.AnimationMixer(model);
    gltf.animations.forEach(clip => {
      const a = mixer.clipAction(clip);
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.play();
    });
    mixer.update(0);
    model.updateMatrixWorld(true);

    // frame from the posed bounding box, facing the viewer
    const camera = this._camera;
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    model.position.sub(center);
    const fitH = (size.y / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const fitW = (size.x / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(fitH, fitW) * 1.4 + size.z / 2;
    camera.position.set(0, 0, dist);
    camera.lookAt(0, 0, 0);
  }
}
customElements.define('vlad-stage', VladStage);
