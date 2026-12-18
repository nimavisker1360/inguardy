import test from "node:test"
import assert from "node:assert/strict"
import {defaults,displayTime,resolveZone,countdown,validZone} from "./display-time"
import {directionName,distanceLabel,languageName} from "./playbooks/blueprint"
import {mergeRules,score} from "./checklists/run"
const reset="2026-12-31T20:30:00Z"
for(const [timeZone,expected] of Object.entries({
 "Europe/Istanbul":"2026-12-31 · 23:30","Asia/Tehran":"2027-01-01 · 00:00","Europe/London":"2026-12-31 · 20:30","America/New_York":"2026-12-31 · 15:30","Asia/Dubai":"2027-01-01 · 00:30","Asia/Kolkata":"2027-01-01 · 02:00","Australia/Sydney":"2027-01-01 · 07:30",UTC:"2026-12-31 · 20:30"
}))test(timeZone+" local reset and year boundary",()=>assert.equal(displayTime(reset,{...defaults,timeZone}),expected))
test("IANA detection, manual priority and fallback",()=>{
 assert.equal(resolveZone({...defaults,mode:"manual",zone:"Asia/Kolkata"},"Asia/Tehran"),"Asia/Kolkata")
 assert.equal(resolveZone({...defaults,zone:"Asia/Kolkata"},"Asia/Tehran"),"Asia/Tehran")
 assert.equal(resolveZone(defaults,"broken"),"UTC")
 assert.equal(validZone("+0330"),false)
 assert.equal(displayTime(reset,{...defaults,timeZone:"Europe/Istanbul",hourCycle:"12",dateFormat:"DD/MM/YYYY",seconds:true}),"31/12/2026 · 11:30:00 PM")
})
test("New York spring gap and autumn repeated hour",()=>{
 const render=(s:string)=>displayTime(s,{...defaults,timeZone:"America/New_York"},"time")
 assert.deepEqual(["2026-03-08T06:59Z","2026-03-08T07:00Z","2026-11-01T05:59Z","2026-11-01T06:00Z"].map(render),["01:59","03:00","01:59","01:00"])
})
test("countdown does not wrap days or round early",()=>{
 assert.deepEqual([90000000,1001,1,0,-1].map(countdown),["25:00:00","00:00:02","00:00:01","00:00:00","00:00:00"])
})
test("labels",()=>{
 assert.equal(directionName("BOTH"),"Both Directions")
 assert.equal(distanceLabel({unit:"price",value:6}),"6.00 Price Distance")
 assert.equal(languageName("fa"),"فارسی")
})
test("unanswered, partial, failure, critical priority and recovery",()=>{
 const r=mergeRules([{source:"test",items:[true,false,true].map((isCritical,i)=>({isCritical,isRequired:true,expectedAnswer:"YES",allowNA:false,title:"Rule "+i}))}])
 assert.equal(score(r).status,"notStarted")
 r[0].answer="YES"
 assert.equal(score(r).status,"inProgress")
 r[1].answer="NO"
 assert.equal(score(r).status,"review")
 assert.equal(score(r).compliance,50)
 r[2].answer="NO"
 assert.equal(score(r).status,"criticalFailed")
 assert.equal(score(r).completion,100)
 assert.deepEqual(score(r).failures,["Rule 1","Rule 2"])
 r[1].answer=r[2].answer="YES"
 assert.equal(score(r).status,"completed")
})