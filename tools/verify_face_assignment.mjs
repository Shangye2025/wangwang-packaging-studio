import assert from "node:assert/strict";
import {inferFace,planAssignments,reassign} from "../src/domain/face-assignment.js";

for (const [input,expected] of [
  ["2026-正面-01.jpg","front"],["礼盒_背板.psd","back"],["右.png","right"],
  ["cupLeft.tiff","left"],["wrap-UP-03.pdf","top"],["底盖稿件.jpeg","bottom"],
  ["coffeeCup.png",null],["bright_logo.jpg",null],["unused_covering.psd",null],
  ["茶叶-正面+背面.jpg",null],["front_bottom.ai",null],["上海特产.jpg",null],
  ["topBack.jpg",null],["ＦＲＯＮＴ01.PNG","front"],["cropped_leftside.png",null],
]) assert.equal(inferFace(input),expected,input);
const files = ["front.png","front-2.jpg","right.png","cup.png","top.psd","side-file.tif"].map(name=>({name}));
const plan=planAssignments(files,{left:{url:"example"}});
assert.equal(plan[1].faceId,"back");
assert.equal(plan[2].faceId,"right");
assert.equal(plan[4].faceId,"top");
assert.equal(new Set(plan.map(row=>row.faceId)).size,6);
const swapped=reassign(plan,0,"top");
assert.equal(swapped[0].faceId,"top");
assert.equal(swapped[4].faceId,"front");
assert.equal(plan[0].faceId,"front");
assert.throws(()=>planAssignments([...files,files[0]],{}),/最多/);
console.log("PASS unambiguous Chinese, tokenized English, duplicate, fallback, swap, over-limit");
