export function FaceGrid({ faces, textures, craftLayers, selectedFaceId, activeLayerMode, onSelectFace }) {
  return (
    <div className="face-grid">
      {faces.map((face) => {
        const printReady = Boolean(textures[face.id]);
        const craftReady = Boolean(craftLayers[face.id]);
        const activeLayer = activeLayerMode === "craft" ? craftLayers[face.id] : textures[face.id];
        return (
          <button
            className={`face-tile ${face.id === selectedFaceId ? "active" : ""}`}
            type="button"
            key={face.id}
            onClick={() => onSelectFace(face.id)}
          >
            <span className="face-tile-preview">
              {activeLayer?.url ? <img src={activeLayer.url} alt={activeLayer.name} /> : face.label.slice(0, 1)}
            </span>
            <span>
              <strong>{face.label}</strong>
              <small>{activeLayerMode === "craft" ? (craftReady ? "工艺已设置" : "待设置工艺") : (printReady ? "印刷已载入" : "待上传")}</small>
            </span>
            <i aria-hidden="true" className={craftReady ? "dot ready" : "dot"} title={craftReady ? "已有工艺 mask" : "暂无工艺 mask"} />
          </button>
        );
      })}
    </div>
  );
}
