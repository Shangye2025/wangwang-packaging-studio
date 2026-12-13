import {faceNameAliases, faces} from "../utils/studio.js";

const phrases = {
  top:/顶面|顶盖|盒顶|上盖|上面|顶板/,
  front:/正面|前面|主画面|主视图|正视|前板/,
  right:/右面|右侧|右板/,
  left:/左面|左侧|左板/,
  back:/背面|后面|背板|后板/,
  bottom:/底面|底盖|盒底|底板|下盖|下面/,
};

export function inferFace(fileName) {
  const normalized = fileName.normalize("NFKC").replace(/\.[^.]+$/,"").replace(/([a-z])([A-Z])/g,"$1 $2").toLowerCase();
  const pieces = new Set(normalized.match(/[a-z]+|[\u3400-\u9fff]+/g) || []);
  const hits = faces.filter(({id}) => phrases[id].test(normalized) || faceNameAliases[id].some(alias => pieces.has(alias)));
  return hits.length === 1 ? hits[0].id : null;
}

export function planAssignments(files, textures) {
  if (files.length > faces.length) throw new Error("一次最多导入 6 张分面图。已选 " + files.length + " 张，请分批选择，原图未改动。");
  const available = new Set(faces.map(face=>face.id));
  const rows = Array.from(files, file => {
    const hint = inferFace(file.name);
    const faceId = available.delete(hint) ? hint : null;
    return {file, faceId, reason:faceId ? "按文件名匹配" : hint ? "名称重复，请核对" : "无法识别，请核对"};
  });
  for (const row of rows) {
    if (!row.faceId) {
      row.faceId = [...available].find(id => !textures[id]) || [...available][0];
      available.delete(row.faceId);
    }
  }
  return rows;
}

export function reassign(rows, index, faceId) {
  const previous = rows[index].faceId;
  if (previous === faceId) return rows;
  return rows.map((row,i) => i === index || row.faceId === faceId
    ? {...row,faceId:i===index ? faceId : previous, reason:"手动分配"} : row);
}
