import test from 'node:test';
import assert from 'node:assert/strict';
import {recognizeNote, cleanPhoto} from '../../server/note-photo.mjs';
import {memberService} from '../../server/member-service.mjs';
import {blendRecipe} from '../../workshop/model.js';

const photo = 'data:image/jpeg;base64,/9j/AA==';
const mockVision = note => async () => Response.json({
 status:'completed', output:[{content:[{type:'output_text',text:JSON.stringify(note)}]}]
});

test('recognized worksheet rows feed the existing workshop analysis', async () => {
 const rows = ['T5','M1','M9','L1','L5','L9'].map((code, index) => ({code,drops:index?10:20,uncertain:false}));
 const note = await recognizeNote(photo,{key:'test',model:'test',fetchImpl:mockVision({total:70,rows})});
 const blend = blendRecipe({kind:'individual',targetTotal:note.total,ingredients:note.rows});
 assert.equal(blend.totalDrops,70);
 assert.equal(blend.ingredients.length,6);
 assert.equal(blend.ingredients[0].drops,20);
});

test('unreadable counts stay empty and duplicate row codes are rejected', async () => {
 const row = {code:'T5',drops:null,uncertain:true};
 const options = {key:'test',model:'test'};
 const note = await recognizeNote(photo,{...options,fetchImpl:mockVision({total:70,rows:[row]})});
 assert.deepEqual(note.rows,[row]);
 await assert.rejects(recognizeNote(photo,{...options,fetchImpl:mockVision({total:70,rows:[row,row]})}),{status:422});
 assert.throws(() => cleanPhoto('data:image/svg+xml;base64,AAAA'),{status:400});
});

test('a member session alone cannot read the workshop manager list or photos', async () => {
 const sql = {unsafe:async () => assert.fail('No record query without an administrator token')};
 for (const op of ['staff-blends','staff-note-photo']) {
  await assert.rejects(memberService({input:{op},token:'a'.repeat(64),sql}),{status:403});
 }
});
