using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
namespace Buklod.Empire {
    public enum ArenaPing { AttackGather, DefendCore, Help }
    public enum ArenaDifficulty { Beginner, Normal, Advanced, Expert, Grandmaster }
    public enum VillageWorkerOrder { Gather, Return, Hold }
    public enum VillageArmyOrder { Advance, GuardBase, FollowHero, HoldPosition }
    public enum VillageFormation { Line, Wedge, Column }
    public enum VillageBuildOrder { Depot, GuardPost, Repair, Farm, Barracks, Market, House }
    public enum VillageResourceKind { Wood, Stone, Food, Crystal, Gold }
    public sealed class VillageConstructionOrder {
        public readonly VillageBuildOrder Kind;public readonly Vector2 Position;public readonly int TargetId;
        public float Progress {get;internal set;}
        public float Duration=>Kind==VillageBuildOrder.Repair?3:Kind==VillageBuildOrder.Depot?6:Kind==VillageBuildOrder.Farm?5:Kind==VillageBuildOrder.Barracks?9:Kind==VillageBuildOrder.House?5:8;
        public float Completion=>Mathf.Clamp01(Progress/Duration);
        internal VillageConstructionOrder(VillageBuildOrder kind,Vector2 position,int targetId=0){Kind=kind;Position=position;TargetId=targetId;}
    }
    public sealed class VillageResourceNode {
        public readonly int Id,StructureId;
        public ArenaTeam Team {get;internal set;}
        public float CaptureProgress {get;internal set;}
        public bool Capturable=>StructureId==0&&!Renewable&&Stock>1e-6;
        public readonly Vector2 Position;
        public readonly VillageResourceKind Kind;
        public readonly double Capacity;
        public double Stock {get;internal set;}
        public bool Renewable=>Kind==VillageResourceKind.Food;
        public double Wood=>Kind==VillageResourceKind.Wood?Stock:0;
        public double Stone=>Kind==VillageResourceKind.Stone?Stock:0;
        public double Crystal=>Kind==VillageResourceKind.Crystal?Stock:0;
        public double Food=>Kind==VillageResourceKind.Food?Stock:0;
        public double Gold=>Kind==VillageResourceKind.Gold?Stock:0;
        internal VillageResourceNode(int id,ArenaTeam team,Vector2 position,VillageResourceKind kind,double capacity,int structureId=0){Id=id;Team=team;Position=position;Kind=kind;Capacity=capacity;Stock=capacity;StructureId=structureId;}
    }
    public sealed class BattleUnit {
        public readonly int Id; public readonly ArenaTeam Team; public readonly BattleTargetKind Kind;
        public readonly SkillActor State; public readonly ArenaLane Lane;
        public readonly bool Core, Temporary; public readonly MinionRole Role;
        public bool IsDepot {get;internal set;} public bool IsGuardPost {get;internal set;}
        public bool IsFarm {get;internal set;} public bool IsBarracks {get;internal set;}
        public bool IsMarket {get;internal set;} public bool IsHouse {get;internal set;}
        public bool PaidMinion {get;internal set;}
        public WildernessKind? RecruitedCreature {get;internal set;}
        internal VillageArmyOrder? IndividualOrder;
        internal Vector2? ArmyWaypoint;
        internal int ArmyAttackTargetId;
        public bool IsVillageBuilding=>IsDepot||IsGuardPost||IsFarm||IsBarracks||IsMarket||IsHouse;
        internal bool IsCombatStructure=>Kind==BattleTargetKind.Structure&&(!IsVillageBuilding||IsGuardPost);
        public VillageConstructionOrder Construction {get;internal set;}
        public int RepairSequence {get;internal set;}
        public int ConstructionWorkSequence {get;internal set;}
        public readonly Vector2 Spawn; public Vector2 Position {get;internal set;}
        public float Power=1, AttackDamage=18, Expires=float.PositiveInfinity, RespawnAt, Xp;
        public int Gold=120, TowerLevel=1;
        public int Kills {get;internal set;} public int Deaths {get;internal set;} public int Assists {get;internal set;}
        // Presentation receipt for successful active rewards, never passive gold or settlement.
        public int EarnedFeedbackSequence {get;internal set;}
        // Presentation-only receipts; increment only after an accepted action.
        public int PickupFeedbackSequence {get;internal set;}
        public string LastPickupFeedbackEffect {get;internal set;}
        public int RelicFeedbackSequence {get;internal set;}
        public int PurchaseFeedbackSequence {get;internal set;}
        internal int AggressorId, LastTowerTarget, ConsecutiveTowerHits,KillStreak,ConsecutiveDeaths;
        internal int CriticalHitSequence;
        public float DamageDealt {get;internal set;} public float DamageTaken {get;internal set;}
        internal float AggroUntil;
        internal readonly Dictionary<int,float> RecentHeroDamage=new Dictionary<int,float>();
        public float TowerDamageMultiplier=1;
        public VillageMember Villager {get;internal set;}
        public VillageWorkerOrder WorkerOrder {get;internal set;}=VillageWorkerOrder.Gather;
        public double CargoWood {get;internal set;} public double CargoStone {get;internal set;} public double CargoCrystal {get;internal set;}
        public double CargoFood {get;internal set;} public double CargoGold {get;internal set;}
        public double Cargo=>CargoWood+CargoStone+CargoCrystal+CargoFood+CargoGold;
        public VillageResourceKind? PreferredResource {get;internal set;}
        public int ResourceNodeId {get;internal set;}
        internal int LastHarvestTick=-1;
        public bool RevivedMinion {get;internal set;}
        internal void ClearCargo(){CargoWood=CargoStone=CargoCrystal=CargoFood=CargoGold=0;ResourceNodeId=0;}
        internal void AddCargo(VillageResourceKind kind,double amount){switch(kind){case VillageResourceKind.Wood:CargoWood+=amount;break;case VillageResourceKind.Stone:CargoStone+=amount;break;case VillageResourceKind.Crystal:CargoCrystal+=amount;break;case VillageResourceKind.Food:CargoFood+=amount;break;case VillageResourceKind.Gold:CargoGold+=amount;break;}}
        internal int VillageThreatId;
        internal float VillageThreatUntil;
        public Vector2 AttackFacing {get;internal set;}
        public Vector2 LastAttackTargetPosition {get;internal set;}
        public bool Retreat; public float LastAttack=float.NegativeInfinity;
        public ArenaTactic Tactic {get;internal set;}=ArenaTactic.Renew;
        public float TacticReadyAt {get;internal set;}
        public float RecallEnds {get;internal set;}
        public bool IsRecalling=>RecallEnds>0;
        internal bool Jungler;
        internal int ResolveStacks,RhythmStacks,TriageSeen;
        internal float ResolveAt,TrailReady,RhythmAt=float.NegativeInfinity,HarmonyAt,TriageUntil;
        internal bool TriageUsed;
        internal Vector2 TriageOrigin;
        public readonly HashSet<string> Gear=new HashSet<string>();
        internal readonly Dictionary<string,ArenaRelicDefinition> RelicSlots=new Dictionary<string,ArenaRelicDefinition>();
        public IReadOnlyDictionary<string,ArenaRelicDefinition> Relics {get;}
        internal ArenaRelicStats RelicStats;
        public CovenantLoadout? Covenant {get;internal set;}
        internal CovenantStats CovenantBonus;
        internal readonly Dictionary<int,int> HeroKillHistory=new Dictionary<int,int>();
        internal BattleUnit(int id,ArenaTeam team,BattleTargetKind kind,SkillActor state,Vector2 pos,ArenaLane lane,bool core=false,bool temporary=false,MinionRole role=MinionRole.Infantry){
            Id=id;Team=team;Kind=kind;State=state;Spawn=Position=pos;Lane=lane;Core=core;Temporary=temporary;Role=role;Relics=new System.Collections.ObjectModel.ReadOnlyDictionary<string,ArenaRelicDefinition>(RelicSlots);
        }
    }
    // Match-local Unity C# simulation. Original Genesis Rift size and cover. Rendering,
    // NavMesh and village adapter are separate integration tasks; no persistent economy.
    public interface IBattleNavigation {
        bool CanTraverse(Vector2 from,Vector2 to);
        bool TryWaypoint(Vector2 from,Vector2 goal,out Vector2 waypoint);
    }
    public sealed class OfflineBattle : IHeroSkillWorld, IVillageBattle, IVillageLogistics, IVillageConstruction, IVillageWorkGate {
        public const float Width=320, Height=220, Step=.1f;
        private static readonly float[] LaneY={Height*.19f,Height*.5f,Height*.81f};
        private static readonly Vector3[] OriginalCover={
            new Vector3(.29f,.23f,.025f),new Vector3(.71f,.77f,.025f),new Vector3(.42f,.41f,.025f),
            new Vector3(.58f,.59f,.025f),new Vector3(.48f,.81f,.018f),new Vector3(.52f,.19f,.018f)};
        private readonly List<BattleUnit> units=new List<BattleUnit>();
        private readonly Dictionary<SkillActor,BattleUnit> byState=new Dictionary<SkillActor,BattleUnit>();
        private readonly List<(Vector2 position,float radius,float expires)> cover=new List<(Vector2,float,float)>();
        private readonly MinionWaveDirector waves=new MinionWaveDirector();
        private readonly NeutralObjectiveDirector wilderness=new NeutralObjectiveDirector();
        public IReadOnlyList<WildernessCamp> Camps=>wilderness.Camps;
        public sealed class JungleHazard {
            public readonly int Id; public readonly bool Demon; public readonly Vector2 Home;
            public Vector2 Position {get;internal set;}
            public int AttackSequence {get;internal set;}
            public float WarningRadius=>Demon?15f:11f;
            internal float NextAttack,Windup; internal int Target;
            internal JungleHazard(int id,bool demon,Vector2 home){Id=id;Demon=demon;Home=Position=home;}
        }
        readonly JungleHazard[] hazards={new JungleHazard(1,true,new Vector2(135,72)),new JungleHazard(2,true,new Vector2(185,148)),new JungleHazard(3,false,new Vector2(91,125)),new JungleHazard(4,false,new Vector2(229,95))};
        public IReadOnlyList<JungleHazard> JungleHazards=>Array.AsReadOnly(hazards);
        public bool JungleHazardsActive=>!IsAuthoritative&&!Finished&&Time>=20&&Time<OfflineMatchRules.MatchLimit;
        public static bool InHazardRange(Vector2 position,Vector2 hazard,float radius)=>radius>0&&(position-hazard).sqrMagnitude<=radius*radius;
        public string JungleWarning {
            get {
                if(!JungleHazardsActive||!Player.State.Alive)return "";
                foreach(var hazard in hazards)if(InHazardRange(Player.Position,hazard.Position,hazard.WarningRadius))
                    return hazard.Demon?"DANGER: DEMON TERRITORY - retreat!":"DANGER: VENOM SNAKE - avoid!";
                return "";
            }
        }
        public const int VenomTicks=3;
        public const float VenomTickFraction=.02f;
        readonly Dictionary<int,(int remaining,float next)> jungleVenom=new Dictionary<int,(int,float)>();
        void HazardDamage(BattleUnit target,float fraction){
            var state=target.State;if(!state.Alive||state.Buff("invulnerable",Time)>0)return;
            target.RecallEnds=0;float before=state.Health;
            float damage=state.MaxHealth*fraction*(1-Mathf.Clamp(state.Buff("guard",Time),0,.4f));
            state.Health=Mathf.Max(0,state.Health-state.Absorb(damage,Time));target.DamageTaken+=before-state.Health;
            if(!state.Alive){jungleVenom.Remove(target.Id);target.Deaths++;target.KillStreak=0;target.RespawnAt=Time+OfflineMatchRules.RespawnDelay(Time);target.RecentHeroDamage.Clear();CheckElimination(target.Position);}
        }
        void AdvanceVenom(){
            if(jungleVenom.Count==0)return;
            foreach(var id in jungleVenom.Keys.ToArray()){
                var target=units.FirstOrDefault(u=>u.Id==id&&u.State.Alive);
                if(target==null){jungleVenom.Remove(id);continue;}
                var poison=jungleVenom[id];if(Time<poison.next)continue;
                if(poison.remaining<=1)jungleVenom.Remove(id);
                else jungleVenom[id]=(poison.remaining-1,poison.next+1f);
                HazardDamage(target,VenomTickFraction);if(Finished)return;
            }
        }
        void AdvanceJungleHazards(){
            if(!JungleHazardsActive){jungleVenom.Clear();return;}
            AdvanceVenom();if(Finished)return;
            foreach(var h in hazards){
                var target=units.FirstOrDefault(u=>u.Id==h.Target&&u.Kind==BattleTargetKind.Hero&&u.State.Alive&&InHazardRange(u.Position,h.Home,h.Demon?22:12)&&ClearSight(h.Position,u.Position));
                if(target==null){
                    h.Target=0;h.Windup=0;
                    target=units.Where(u=>u.Kind==BattleTargetKind.Hero&&u.State.Alive&&InHazardRange(u.Position,h.Home,h.Demon?18:10)&&InHazardRange(u.Position,h.Position,h.Demon?12:7)&&ClearSight(h.Position,u.Position)).OrderBy(u=>(u.Position-h.Position).sqrMagnitude).ThenBy(u=>u.Id).FirstOrDefault();
                    if(target!=null){h.Target=target.Id;h.Windup=Time+1.2f;}
                }
                var goal=target!=null?target.Position:h.Home+new Vector2(Mathf.Cos(Time*.22f+h.Id),Mathf.Sin(Time*.22f+h.Id))*(h.Demon?5:3);
                var next=Vector2.MoveTowards(h.Position,goal,Step*(h.Demon?5.5f:3.8f));
                if(h.Demon||!Blocked(next))h.Position=next;
                if(target==null||Time<h.Windup||Time<h.NextAttack||!InHazardRange(target.Position,h.Position,h.Demon?3.8f:2.6f)||!ClearSight(h.Position,target.Position))continue;
                h.NextAttack=Time+(h.Demon?1.8f:2.4f);h.AttackSequence++;
                var state=target.State;if(state.Buff("invulnerable",Time)>0)continue;
                HazardDamage(target,h.Demon?.13f:.09f);
                if(!h.Demon&&state.Alive){
                    state.Set("slow",.25f,Time+3,Time);
                    // Existing venom runs to completion; repeated bites cannot stack or postpone ticks.
                    if(!jungleVenom.ContainsKey(target.Id))jungleVenom[target.Id]=(VenomTicks,Time+1f);
                }
                if(Finished)return;
            }
        }
        private static readonly Vector3[] Concealment={new Vector3(.25f,.38f,.022f),new Vector3(.75f,.62f,.022f),new Vector3(.40f,.73f,.02f),new Vector3(.60f,.27f,.02f)};
        private readonly VillageSystem[] villages=new VillageSystem[2];
        private readonly List<VillageResourceNode> resourceNodes=new List<VillageResourceNode>();
        public IReadOnlyList<VillageResourceNode> ResourceNodes=>resourceNodes.AsReadOnly();
        public const double CargoLimit=36;
        public const int FactionMinionLimit=120;
        private int nextResourceId;
        private VillageResourceNode AddNode(ArenaTeam team,Vector2 p,VillageResourceKind kind,double capacity,int structureId=0){
            var n=new VillageResourceNode(++nextResourceId,team,p,kind,capacity,structureId);resourceNodes.Add(n);return n;
        }
        private bool NodeOperational(VillageResourceNode n)=>n.StructureId==0||units.Any(u=>u.Id==n.StructureId&&u.IsFarm&&u.State.Alive);
        private VillageResourceNode WorkerNode(BattleUnit u){
            var options=resourceNodes.Where(n=>n.Team==u.Team&&n.Stock>1e-6&&NodeOperational(n)&&(!u.PreferredResource.HasValue||n.Kind==u.PreferredResource.Value)).ToArray();
            var pinned=options.FirstOrDefault(n=>n.Id==u.ResourceNodeId);if(pinned!=null)return pinned;
            // Never mix resource types during a trip or silently discard undelivered cargo.
            if(u.Cargo>1e-6)return null;
            var bank=villages[(int)u.Team];
            var selected=options.Where(n=>bank.ResourceBalance(n.Kind)<VillageSystem.ResourceCap-1e-6)
                .OrderBy(n=>bank.ResourceBalance(n.Kind)/VillageSystem.ResourceTarget(n.Kind))
                .ThenBy(n=>n.Kind).ThenBy(n=>Vector2.Distance(n.Position,u.Position)).ThenBy(n=>n.Id).FirstOrDefault();
            u.ResourceNodeId=selected?.Id??0;return selected;
        }
        private BattleUnit Gatherer(ArenaTeam team,string id)=>units.FirstOrDefault(u=>u.Team==team&&u.State.Alive&&u.Villager?.Alive==true&&u.Villager.Job.Id==id&&u.Villager.Job.Effect==VillageEffect.Gather);
        public bool OrderPlayerWorker(string id,VillageWorkerOrder order)=>!IsAuthoritative&&!AutonomousTraining&&OrderWorker(Player.Team,id,order);
        private bool OrderWorker(ArenaTeam team,string id,VillageWorkerOrder order){
            if(Finished||Time>=OfflineMatchRules.MatchLimit||!Enum.IsDefined(typeof(VillageWorkerOrder),order))return false;
            var worker=Gatherer(team,id);if(worker==null)return false;
            worker.WorkerOrder=order==VillageWorkerOrder.Gather&&worker.Cargo>=CargoLimit-1e-6?VillageWorkerOrder.Return:order;
            if(order==VillageWorkerOrder.Gather&&worker.Cargo<=1e-6)worker.ResourceNodeId=0;
            return true;
        }
        public bool OrderPlayerResource(string id,VillageResourceKind? resource)=>!IsAuthoritative&&!AutonomousTraining&&OrderResource(Player.Team,id,resource);
        private bool OrderResource(ArenaTeam team,string id,VillageResourceKind? resource){
            if(Finished||Time>=OfflineMatchRules.MatchLimit||resource.HasValue&&!Enum.IsDefined(typeof(VillageResourceKind),resource.Value))return false;
            var worker=Gatherer(team,id);if(worker==null)return false;worker.PreferredResource=resource;worker.ResourceNodeId=0;
            worker.WorkerOrder=worker.Cargo>1e-6?VillageWorkerOrder.Return:VillageWorkerOrder.Gather;return true;
        }
        // Local role auras require an actual living nearby allied hero; no global or stacked bonus.
        private bool RoleNearby(ArenaTeam team,Vector2 position,string id)=>!IsAuthoritative&&units.Any(h=>h.Team==team&&h.Kind==BattleTargetKind.Hero&&h.State.Alive&&h.State.Kit.Id==id&&(h.Position-position).sqrMagnitude<=100f);
        // Adapter calls are only valid during the canonical worker job's due window.
        bool IVillageLogistics.TryGather(ArenaTeam team,string workerId,double wood,double stone,double crystal){
            if(!ExecutingJob(team,VillageEffect.Gather,workerId))return false;
            var u=units.FirstOrDefault(x=>x.Team==team&&x.State.Alive&&x.Villager?.Alive==true&&x.Villager.Job.Id==workerId&&x.Villager.Job.Effect==VillageEffect.Gather);
            if(u==null||u.WorkerOrder!=VillageWorkerOrder.Gather||u.Villager.Remaining>0||u.LastHarvestTick==tick||!u.State.CanMove(Time)||!u.State.CanCast(Time))return false;
            var n=WorkerNode(u);if(n==null||Vector2.Distance(n.Position,u.Position)>2.5f)return false;
            // Ignore caller-supplied quantities; source of truth is the living worker's canonical rate.
            double rate=(team==ArenaTeam.Lux?1:1.4)*(u.Villager.Level>=5?1.2:1)*HeroRoles.HarvestMultiplier(RoleNearby(team,u.Position,"vhen"),IsAuthoritative);
            double amount=Math.Min(n.Stock,Math.Min(CargoLimit-u.Cargo,12*u.Villager.Power*rate));
            if(amount<=1e-6)return false;
            u.LastHarvestTick=tick;n.Stock-=amount;u.AddCargo(n.Kind,amount);
            if(u.Cargo>=CargoLimit-1e-6||n.Stock<=1e-6)u.WorkerOrder=VillageWorkerOrder.Return;
            return true;
        }
        private readonly HashSet<int> rewardedResourceSites=new HashSet<int>();
        private void AdvanceResourceNodes(){
            if(Time>=OfflineMatchRules.MatchLimit)return;
            resourceNodes.RemoveAll(n=>n.StructureId!=0&&!NodeOperational(n));
            if(tick%100==0)foreach(var n in resourceNodes)if(n.Renewable)n.Stock=Math.Min(n.Capacity,n.Stock+12);
            foreach(var n in resourceNodes){
                if(!n.Capturable){n.CaptureProgress=0;continue;}
                var challenger=n.Team==ArenaTeam.Lux?ArenaTeam.Tenebra:ArenaTeam.Lux;
                bool attacker=units.Any(u=>u.Team==challenger&&u.Kind==BattleTargetKind.Hero&&u.State.CanMove(Time)&&u.State.CanCast(Time)&&Vector2.Distance(u.Position,n.Position)<=4&&ClearSight(u.Position,n.Position));
                bool defender=units.Any(u=>u.Team==n.Team&&u.State.Alive&&!u.Temporary&&Vector2.Distance(u.Position,n.Position)<=8);
                if(!attacker||defender){n.CaptureProgress=0;continue;}
                n.CaptureProgress+=Step;
                if(n.CaptureProgress+.001f>=8){
                    n.Team=challenger;n.CaptureProgress=0;
                    string resource=n.Kind==VillageResourceKind.Wood?"wood":n.Kind==VillageResourceKind.Gold?"gold":n.Kind==VillageResourceKind.Stone?"stone":null;
                    if(!IsAuthoritative&&!AutonomousTraining&&resource!=null&&!rewardedResourceSites.Contains(n.Id)
                        &&SpawnResourcePouch(challenger,n.Position,resource,8,"resource-site-cache","Captured Resource Cache",priority:1))
                        rewardedResourceSites.Add(n.Id);
                }
            }
        }
        private BattleUnit Builder(ArenaTeam team)=>units.FirstOrDefault(u=>u.Team==team&&u.Villager?.Job.Effect==VillageEffect.Build&&u.State.Alive);
        private BattleUnit Depot(BattleUnit worker)=>units.Where(u=>u.Team==worker.Team&&u.State.Alive&&(u.Core||u.IsDepot)).OrderBy(u=>Dist(worker,u)).ThenBy(u=>u.Id).FirstOrDefault();
        public bool HasConstructionOrder(ArenaTeam team)=>Builder(team)?.Construction!=null;
        private ArenaTeam? advancingVillage;
        bool IVillageWorkGate.IsVillageTick(ArenaTeam team)=>advancingVillage==team;
        private bool ExecutingJob(ArenaTeam team,VillageEffect effect,string workerId=null)=>!Finished&&Time<OfflineMatchRules.MatchLimit&&ArenaDraftRules.ValidTeam(team)&&advancingVillage==team&&villages[(int)team]?.ActiveJob is VillageMember job&&job.Job.Effect==effect&&(workerId==null||job.Job.Id==workerId);
        bool IVillageWorkGate.CanWork(ArenaTeam team,string workerId)=>!Finished&&Time<OfflineMatchRules.MatchLimit&&units.Any(u=>u.Team==team&&u.Villager?.Job.Id==workerId&&u.Villager.Alive&&u.State.CanCast(Time));
        private bool CanConstructAt(ArenaTeam team,VillageBuildOrder kind,Vector2 p){
            if(!Finite(p)||Blocked(p,2)||kind!=VillageBuildOrder.Depot&&kind!=VillageBuildOrder.GuardPost&&kind!=VillageBuildOrder.Farm&&kind!=VillageBuildOrder.Barracks&&kind!=VillageBuildOrder.Market&&kind!=VillageBuildOrder.House)return false;
            if(navigation!=null&&!navigation.CanTraverse(p,p))return false;
            if((team==ArenaTeam.Lux?p.x>Width*.48f:p.x<Width*.52f)||Vector2.Distance(Base(team),p)>65)return false;
            if(units.Any(u=>u.Kind==BattleTargetKind.Structure&&u.State.Alive&&Vector2.Distance(u.Position,p)<5))return false;
            if(resourceNodes.Any(n=>Vector2.Distance(n.Position,p)<4))return false;
            return units.Count(u=>u.Team==team&&u.State.Alive&&(kind==VillageBuildOrder.Depot?u.IsDepot:kind==VillageBuildOrder.GuardPost?u.IsGuardPost:kind==VillageBuildOrder.Farm?u.IsFarm:kind==VillageBuildOrder.Barracks?u.IsBarracks:kind==VillageBuildOrder.Market?u.IsMarket:u.IsHouse))<(kind==VillageBuildOrder.Farm?3:kind==VillageBuildOrder.Market?1:kind==VillageBuildOrder.House?4:2);
        }
        private bool QueueConstruction(ArenaTeam team,VillageBuildOrder kind,Vector2 p,int targetId=0){
            if(Finished||Time>=OfflineMatchRules.MatchLimit)return false;
            var builder=Builder(team);if(builder==null||builder.Construction!=null)return false;
            if(kind==VillageBuildOrder.Repair){
                var target=units.FirstOrDefault(u=>u.Id==targetId&&u.Team==team&&u.Kind==BattleTargetKind.Structure&&!u.Temporary&&u.State.Alive&&u.State.Health<u.State.MaxHealth);
                if(target==null)return false;p=target.Position;
            }else if(!CanConstructAt(team,kind,p))return false;
            if(!villages[(int)team].CanFundConstruction(kind))return false;
            builder.Construction=new VillageConstructionOrder(kind,p,targetId);return true;
        }
        public bool CanPlacePlayerBuilding(VillageBuildOrder kind,Vector2 position)=>!IsAuthoritative&&!AutonomousTraining&&!Finished&&Time<OfflineMatchRules.MatchLimit&&Builder(Player.Team)?.Construction==null&&Builder(Player.Team)!=null&&CanConstructAt(Player.Team,kind,position)&&IsPositionVisibleTo(Player.Team,position)&&villages[(int)Player.Team].CanFundConstruction(kind);
        public bool OrderPlayerConstruction(VillageBuildOrder kind,Vector2 position)=>CanPlacePlayerBuilding(kind,position)&&QueueConstruction(Player.Team,kind,position);
        public bool OrderPlayerRepair(int structureId)=>!IsAuthoritative&&!AutonomousTraining&&QueueConstruction(Player.Team,VillageBuildOrder.Repair,Vector2.zero,structureId);
        public bool OrderPlayerRepairMostDamaged(){var target=units.Where(u=>u.Team==Player.Team&&u.Kind==BattleTargetKind.Structure&&!u.Temporary&&u.State.Alive&&u.State.Health<u.State.MaxHealth).OrderBy(u=>u.State.Health/u.State.MaxHealth).ThenBy(u=>u.Id).FirstOrDefault();return target!=null&&OrderPlayerRepair(target.Id);}
        private bool BuildNearBase(ArenaTeam team,VillageBuildOrder kind){
            if(kind==VillageBuildOrder.Repair||!Enum.IsDefined(typeof(VillageBuildOrder),kind))return false;
            float side=team==ArenaTeam.Lux?1:-1;
            for(int x=1;x<=5;x++)for(int y=0;y<=6;y++){float dy=y==0?0:((y%2==1?1:-1)*((y+1)/2)*8);var p=Base(team)+new Vector2(x*8*side,dy*side);if(CanConstructAt(team,kind,p)&&QueueConstruction(team,kind,p))return true;}return false;
        }
        public bool OrderPlayerConstructionNearBase(VillageBuildOrder kind)=>!IsAuthoritative&&!AutonomousTraining&&BuildNearBase(Player.Team,kind);
        private readonly float[] marketReady=new float[2];
        public bool TradePlayerResource(VillageResourceKind resource,bool buy)=>!IsAuthoritative&&!AutonomousTraining&&Trade(Player.Team,resource,buy);
        private bool Trade(ArenaTeam team,VillageResourceKind resource,bool buy){
            if(Finished||Time>=OfflineMatchRules.MatchLimit||!ArenaDraftRules.ValidTeam(team)||Time<marketReady[(int)team]||!units.Any(u=>u.Team==team&&u.IsMarket&&u.State.Alive))return false;
            if(!villages[(int)team].TryMarketTrade(resource,buy))return false;marketReady[(int)team]=Time+8;return true;
        }
        private MinionRole playerMilitaryRole=MinionRole.Infantry;
        private VillageArmyOrder playerArmyOrder=VillageArmyOrder.Advance;
        public MinionRole PlayerMilitaryRole=>playerMilitaryRole;
        public VillageArmyOrder PlayerArmyOrder=>playerArmyOrder;
        public VillageFormation PlayerFormation {get;private set;}=VillageFormation.Line;
        public bool SetPlayerFormation(VillageFormation formation){if(IsAuthoritative||Finished||AutonomousTraining||!Enum.IsDefined(typeof(VillageFormation),formation))return false;PlayerFormation=formation;return true;}
        internal static Vector2 FormationOffset(VillageFormation formation,int index,int count,Vector2 forward,float spacing=2.8f){
            if(count<1||index<0||index>=count)return Vector2.zero;if(forward.sqrMagnitude<.001f)forward=Vector2.right;forward.Normalize();var side=new Vector2(-forward.y,forward.x);
            if(formation==VillageFormation.Column)return -forward*index*spacing;
            if(formation==VillageFormation.Wedge){if(index==0)return Vector2.zero;int row=(index+1)/2;return -forward*row*spacing+side*(index%2==1?-1:1)*row*spacing*.85f;}
            int columns=Mathf.Min(5,count),r=index/columns,col=index%columns,width=Mathf.Min(columns,count-r*columns);return side*(col-(width-1)*.5f)*spacing-forward*r*spacing;
        }
        private bool ValidArmyDestination(Vector2 point)=>Finite(point)&&!Blocked(point)&&IsPositionVisibleTo(Player.Team,point)&&(navigation==null||navigation.CanTraverse(point,point));
        public bool OrderPlayerFormationMove(Vector2 point){
            if(IsAuthoritative||Finished||AutonomousTraining||!ValidArmyDestination(point))return false;
            var army=units.Where(u=>u.Team==Player.Team&&u.PaidMinion&&u.State.Alive).OrderBy(u=>u.Role==MinionRole.Healer?2:u.Role==MinionRole.Mage||u.Role==MinionRole.Gunner?1:0).ThenBy(u=>u.Id).ToArray();if(army.Length==0)return false;
            var center=army.Aggregate(Vector2.zero,(sum,u)=>sum+u.Position)/army.Length;var forward=point-center;var goals=new Vector2[army.Length];
            // Preserve requested formation where possible; fall back to a tighter formation
            // or a column at a narrow bridge. Validate every destination before changing orders.
            bool placed=false;
            foreach(var formation in new[]{PlayerFormation,VillageFormation.Column}.Distinct()){
                foreach(float spacing in new[]{2.8f,2.2f,1.8f}){
                    bool valid=true;for(int i=0;i<army.Length;i++){var goal=point+FormationOffset(formation,i,army.Length,forward,spacing);if(!ValidArmyDestination(goal)){valid=false;break;}goals[i]=goal;}
                    if(valid){placed=true;break;}
                }if(placed)break;
            }
            if(!placed)return false;
            for(int i=0;i<army.Length;i++){army[i].ArmyAttackTargetId=0;army[i].ArmyWaypoint=goals[i];army[i].IndividualOrder=VillageArmyOrder.HoldPosition;}return true;
        }
        private readonly HashSet<WildernessKind>[] creatureContracts={new HashSet<WildernessKind>(),new HashSet<WildernessKind>()};
        public WildernessKind? PlayerCreatureContract {get;private set;}
        public IEnumerable<WildernessKind> PlayerCreatureContracts=>creatureContracts[(int)Player.Team].OrderBy(x=>x);
        internal static MinionRole CreatureRole(WildernessKind kind){switch(kind){case WildernessKind.AzureStag:return MinionRole.Healer;case WildernessKind.StoneGolem:return MinionRole.Siege;case WildernessKind.EmeraldSerpent:return MinionRole.Mage;case WildernessKind.WindFalcon:case WildernessKind.RiverSpirit:return MinionRole.Gunner;default:return MinionRole.Infantry;}}
        public bool OrderPlayerCreature(WildernessKind? kind){if(IsAuthoritative||Finished||AutonomousTraining||kind.HasValue&&!creatureContracts[(int)Player.Team].Contains(kind.Value))return false;PlayerCreatureContract=kind;if(kind.HasValue)playerMilitaryRole=CreatureRole(kind.Value);return true;}
        public bool OrderPlayerMilitaryRole(MinionRole role){if(IsAuthoritative||Finished||AutonomousTraining||!Enum.IsDefined(typeof(MinionRole),role))return false;playerMilitaryRole=role;PlayerCreatureContract=null;return true;}
        public bool OrderPlayerArmy(VillageArmyOrder order){if(IsAuthoritative||Finished||AutonomousTraining||!Enum.IsDefined(typeof(VillageArmyOrder),order))return false;playerArmyOrder=order;foreach(var u in units)if(u.Team==Player.Team&&u.PaidMinion){u.IndividualOrder=null;u.ArmyWaypoint=null;u.ArmyAttackTargetId=0;}return true;}
        private BattleUnit ControlledSoldier(int id)=>units.FirstOrDefault(u=>u.Id==id&&u.Team==Player.Team&&u.PaidMinion&&u.State.Alive);
        public bool OrderPlayerSoldier(int id,VillageArmyOrder order){if(IsAuthoritative||Finished||AutonomousTraining||!Enum.IsDefined(typeof(VillageArmyOrder),order))return false;var u=ControlledSoldier(id);if(u==null)return false;u.IndividualOrder=order;u.ArmyWaypoint=null;u.ArmyAttackTargetId=0;return true;}
        public bool OrderPlayerSoldierMove(int id,Vector2 point){if(IsAuthoritative||Finished||AutonomousTraining||!ValidArmyDestination(point))return false;var u=ControlledSoldier(id);if(u==null)return false;u.ArmyWaypoint=point;u.IndividualOrder=VillageArmyOrder.HoldPosition;u.ArmyAttackTargetId=0;return true;}
        private BattleUnit VisibleArmyTarget(int id,ArenaTeam team)=>units.FirstOrDefault(u=>u.Id==id&&u.Team!=team&&Attackable(u)&&IsVisibleTo(team,u));
        public bool CanPlayerArmyAttack(int targetId)=>!IsAuthoritative&&!AutonomousTraining&&!Finished&&Time<OfflineMatchRules.MatchLimit&&VisibleArmyTarget(targetId,Player.Team)!=null;
        public bool OrderPlayerArmyAttack(int targetId,int soldierId=0){
            if(!CanPlayerArmyAttack(targetId))return false;
            var soldiers=units.Where(u=>u.Team==Player.Team&&u.PaidMinion&&u.State.Alive&&u.Role!=MinionRole.Healer&&(soldierId==0||u.Id==soldierId)).ToArray();
            if(soldiers.Length==0)return false;
            foreach(var soldier in soldiers){soldier.ArmyAttackTargetId=targetId;soldier.ArmyWaypoint=null;soldier.IndividualOrder=VillageArmyOrder.HoldPosition;}
            return true;
        }
        private BattleUnit MilitarySite(ArenaTeam team)=>units.Where(u=>u.Team==team&&u.State.Alive&&u.IsBarracks).OrderBy(u=>u.Id).FirstOrDefault();
        public int PaidTroops(ArenaTeam team)=>units.Count(u=>u.Team==team&&u.PaidMinion&&u.State.Alive);
        public int PaidTroopCapacity(ArenaTeam team)=>Mathf.Max(0,PopulationCapacity(team)-(PopulationUsed(team)-PaidTroops(team)));
        public const int BasePopulation=12, HousePopulation=8, MaxRecruitedWorkers=4;
        private readonly float[] recruitmentEnd=new float[2];
        private readonly int[] recruitmentSite=new int[2];
        public int PopulationCapacity(ArenaTeam team)=>!ArenaDraftRules.ValidTeam(team)?0:(CoreAlive(team)?BasePopulation:0)+HousePopulation*units.Count(u=>u.Team==team&&u.IsHouse&&u.State.Alive);
        // Canonical workers reserve a slot while their core permits revival. Lane waves are a separate MOBA population.
        public int PopulationUsed(ArenaTeam team)=>!ArenaDraftRules.ValidTeam(team)?0:units.Count(u=>u.Team==team&&((u.Villager!=null&&(u.State.Alive||!u.Villager.Recruited&&CanRespawn(team)))||(u.PaidMinion&&u.State.Alive)));
        public bool RecruitmentPending(ArenaTeam team)=>ArenaDraftRules.ValidTeam(team)&&recruitmentEnd[(int)team]>0;
        private bool CanRecruit(ArenaTeam team)=>!Finished&&Time<OfflineMatchRules.MatchLimit&&ArenaDraftRules.ValidTeam(team)&&ProductionSite(team)!=null&&units.Any(u=>u.Team==team&&u.IsHouse&&u.State.Alive)&&PopulationUsed(team)<PopulationCapacity(team)&&units.Count(u=>u.Team==team&&u.Villager?.Recruited==true&&u.State.Alive)<MaxRecruitedWorkers&&villages[(int)team].CanRecruit;
        private bool QueueRecruitment(ArenaTeam team){if(!CanRecruit(team)||RecruitmentPending(team))return false;var site=ProductionSite(team);recruitmentSite[(int)team]=site.Id;recruitmentEnd[(int)team]=Time+12;return true;}
        public bool CanRecruitPlayerGatherer=>!AutonomousTraining&&!RecruitmentPending(Player.Team)&&CanRecruit(Player.Team);
        public bool RecruitPlayerGatherer()=>!AutonomousTraining&&QueueRecruitment(Player.Team);
        public bool CancelPlayerRecruitment(){if(Finished||AutonomousTraining||!RecruitmentPending(Player.Team))return false;recruitmentEnd[(int)Player.Team]=0;recruitmentSite[(int)Player.Team]=0;return true;}
        private void AdvanceRecruitment(){
            foreach(var team in new[]{ArenaTeam.Lux,ArenaTeam.Tenebra}){
                int i=(int)team;
                if(Time>=OfflineMatchRules.MatchLimit||Finished){recruitmentEnd[i]=0;recruitmentSite[i]=0;continue;}
                if(recruitmentEnd[i]<=0){if(tick%100==0&&!TeamHasHumanController(team))QueueRecruitment(team);continue;}
                var site=units.FirstOrDefault(u=>u.Id==recruitmentSite[i]&&u.Team==team&&u.State.Alive&&(u.Core||u.IsBarracks));
                if(site==null){recruitmentEnd[i]=0;recruitmentSite[i]=0;continue;}
                if(Time<recruitmentEnd[i])continue;
                recruitmentEnd[i]=0;recruitmentSite[i]=0;
                if(!CanRecruit(team))continue;
                var member=villages[i].RecruitGatherer();if(member==null)continue;
                var worker=Add(team,BattleTargetKind.Villager,new SkillActor(200),site.Position,ArenaLane.Mid);worker.Villager=member;
            }
        }
        public bool CancelPlayerConstruction(){var builder=Builder(Player.Team);if(IsAuthoritative||AutonomousTraining||Finished||builder?.Construction==null)return false;builder.Construction=null;return true;}
        private void AdvanceConstruction(){
            if(Time>=OfflineMatchRules.MatchLimit){foreach(var u in units)if(u.Construction!=null)u.Construction=null;return;}
            // Defensive RTS bot: one queued job at a time; never spends without a completed action.
            if(tick%20==0){
                foreach(var team in new[]{ArenaTeam.Lux,ArenaTeam.Tenebra}){
                    if(TeamHasHumanController(team))continue;
                    var bot=Builder(team);if(bot==null||bot.Construction!=null)continue;
                    float side=team==ArenaTeam.Lux?1:-1;
                    var damaged=units.Where(u=>u.Team==team&&u.Kind==BattleTargetKind.Structure&&!u.Temporary&&u.State.Alive&&u.State.Health<u.State.MaxHealth*.75f).OrderBy(u=>u.State.Health/u.State.MaxHealth).ThenBy(u=>u.Id).FirstOrDefault();
                    if(!CoreAlive(team)&&Depot(bot)==null&&QueueConstruction(team,VillageBuildOrder.Depot,Base(team)+new Vector2(side*8,side*8)))continue;
                    if(!IsAuthoritative&&units.Any(u=>u.Team==team&&u.IsHouse&&u.State.Alive)&&MilitarySite(team)==null&&BuildNearBase(team,VillageBuildOrder.Barracks))continue;
                    if(!CoreAlive(team)&&ProductionSite(team)==null&&QueueConstruction(team,VillageBuildOrder.Barracks,Base(team)+new Vector2(side*8,-side*8)))continue;
                    if(damaged!=null&&QueueConstruction(team,VillageBuildOrder.Repair,damaged.Position,damaged.Id))continue;
                    if(villages[(int)team].Food<20&&!units.Any(u=>u.Team==team&&u.IsFarm&&u.State.Alive)&&BuildNearBase(team,VillageBuildOrder.Farm))continue;
                    if((PopulationCapacity(team)-PopulationUsed(team)<=4||!units.Any(u=>u.Team==team&&u.IsHouse&&u.State.Alive))&&BuildNearBase(team,VillageBuildOrder.House))continue;
                    if(villages[(int)team].Gold>=40&&!units.Any(u=>u.Team==team&&u.IsMarket&&u.State.Alive))BuildNearBase(team,VillageBuildOrder.Market);
                    if(villages[(int)team].Food<12)Trade(team,VillageResourceKind.Food,true);
                }
            }
            foreach(var builder in units.Where(u=>u.Construction!=null).ToArray()){
                var order=builder.Construction;
                if(!builder.State.Alive){builder.Construction=null;continue;}
                BattleUnit target=null;
                if(order.Kind==VillageBuildOrder.Repair){
                    target=units.FirstOrDefault(u=>u.Id==order.TargetId&&u.Team==builder.Team&&u.State.Alive&&u.State.Health<u.State.MaxHealth);
                    if(target==null){builder.Construction=null;continue;}
                }else if(!CanConstructAt(builder.Team,order.Kind,order.Position)){builder.Construction=null;continue;}
                if(!builder.State.CanMove(Time)||!builder.State.CanCast(Time))continue;
                if(Vector2.Distance(builder.Position,order.Position)>2.5f){Steer(builder,order.Position-builder.Position,4);continue;}
                // A work pulse only after reaching the site and passing the work gate.
                int before=Mathf.FloorToInt((order.Progress+.001f)/.8f);
                order.Progress+=Step*HeroRoles.ConstructionMultiplier(RoleNearby(builder.Team,builder.Position,"ellusur"),IsAuthoritative);
                if(before!=Mathf.FloorToInt((order.Progress+.001f)/.8f)||before==0&&order.Progress<=Step+.001f)builder.ConstructionWorkSequence++;
                float duration=order.Duration;
                if(order.Progress+0.001f<duration)continue;
                if(villages[(int)builder.Team].SpendConstruction(order.Kind)){
                    if(target!=null){target.State.Health=Mathf.Min(target.State.MaxHealth,target.State.Health+35);target.RepairSequence++;}
                    else {
                        var structure=Add(builder.Team,BattleTargetKind.Structure,new SkillActor(order.Kind==VillageBuildOrder.Farm?130:order.Kind==VillageBuildOrder.Depot?180:220),order.Position,ArenaLane.Mid);
                        structure.IsDepot=order.Kind==VillageBuildOrder.Depot;structure.IsGuardPost=order.Kind==VillageBuildOrder.GuardPost;structure.IsFarm=order.Kind==VillageBuildOrder.Farm;structure.IsBarracks=order.Kind==VillageBuildOrder.Barracks;structure.IsMarket=order.Kind==VillageBuildOrder.Market;structure.IsHouse=order.Kind==VillageBuildOrder.House;
                        structure.AttackDamage=structure.IsGuardPost?14:0;
                        if(structure.IsFarm)AddNode(builder.Team,structure.Position,VillageResourceKind.Food,96,structure.Id);
                    }
                }
                builder.Construction=null;
            }
        }
        internal Vector2 PingPosition {get;private set;}
        internal float PingUntil {get;private set;}
        internal Vector2 AlertPosition {get;private set;}
        internal float AlertUntil {get;private set;}
        internal int AlertSequence {get;private set;}
        internal string Milestone {get;private set;}
        internal int MilestoneSequence {get;private set;}
        internal Vector2 ResourceReceiptPosition {get;private set;}
        internal string ResourceReceipt {get;private set;}
        internal int ResourceReceiptSequence {get;private set;}
        float nextPing,nextAlert,lastPlayerKill=float.NegativeInfinity;
        int playerChain;
        bool HumanOffline=>!IsAuthoritative&&!AutonomousTraining;
        public bool SendPlayerPing(ArenaPing ping){
            if(!HumanOffline||Finished||Time<nextPing||!Enum.IsDefined(typeof(ArenaPing),ping))return false;
            var at=Player.Position;
            if(ping==ArenaPing.DefendCore)at=units.FirstOrDefault(u=>u.Team==Player.Team&&u.Core&&u.State.Alive)?.Position??Base(Player.Team);
            else if(ping==ArenaPing.AttackGather){
                var enemy=units.Where(u=>u.Team!=Player.Team&&Attackable(u)&&Dist(Player,u)<=18&&IsVisibleTo(Player.Team,u))
                    .OrderBy(u=>Dist(Player,u)).ThenBy(u=>u.Id).FirstOrDefault();
                if(enemy!=null)at=enemy.Position;
                else {
                    var node=resourceNodes.Where(n=>n.Team==Player.Team&&n.Stock>0&&IsPositionVisibleTo(Player.Team,n.Position))
                        .OrderBy(n=>(at-n.Position).sqrMagnitude).ThenBy(n=>n.Id).FirstOrDefault();
                    if(node!=null)at=node.Position;
                }
            }
            PingPosition=at;PingUntil=Time+6;nextPing=Time+2;
            return true;
        }
        void PublishMilestone(string label){if(HumanOffline){Milestone=label;MilestoneSequence++;}}
        void PublishResource(Vector2 at,string resource,double amount){
            if(!HumanOffline||amount<=1e-6)return;
            ResourceReceiptPosition=at;ResourceReceipt="+"+amount.ToString("0.#")+" "+resource;ResourceReceiptSequence++;
        }
        double DeliverCargo(BattleUnit worker,BattleUnit depot,VillageSystem bank,VillageResourceKind kind,double cargo){
            double delivered=bank.DepositResource(kind,cargo);
            cargo-=delivered;
            if(worker.Team==Player.Team){
                switch(kind){
                    case VillageResourceKind.Wood:GatheredWood+=delivered;break;
                    case VillageResourceKind.Stone:GatheredStone+=delivered;break;
                    case VillageResourceKind.Gold:GatheredGold+=delivered;break;
                }
                PublishResource(depot.Position,kind.ToString(),delivered);
            }
            return cargo;
        }
        private void AdvanceWorkers(){
            foreach(var u in units){
                if(u.Villager?.Job.Effect!=VillageEffect.Gather||!u.Villager.Alive||!u.State.CanMove(Time)||!u.State.CanCast(Time)||Time>=OfflineMatchRules.MatchLimit)continue;
                if(u.WorkerOrder==VillageWorkerOrder.Hold)continue;
                if(u.WorkerOrder==VillageWorkerOrder.Return){
                    var depot=Depot(u);if(depot==null)continue;
                    if(Dist(u,depot)>2.5f){Steer(u,depot.Position-u.Position,4);continue;}
                    // Alternative depots store resources but never restore core respawns or wave production.
                    var bank=villages[(int)u.Team];
                    u.CargoWood=DeliverCargo(u,depot,bank,VillageResourceKind.Wood,u.CargoWood);
                    u.CargoStone=DeliverCargo(u,depot,bank,VillageResourceKind.Stone,u.CargoStone);
                    u.CargoCrystal=DeliverCargo(u,depot,bank,VillageResourceKind.Crystal,u.CargoCrystal);
                    u.CargoFood=DeliverCargo(u,depot,bank,VillageResourceKind.Food,u.CargoFood);
                    u.CargoGold=DeliverCargo(u,depot,bank,VillageResourceKind.Gold,u.CargoGold);
                    if(u.Cargo<=1e-6){u.ClearCargo();u.WorkerOrder=VillageWorkerOrder.Gather;}
                    continue;
                }
                var node=WorkerNode(u);if(node==null){if(u.Cargo>1e-6)u.WorkerOrder=VillageWorkerOrder.Return;continue;}
                if(Vector2.Distance(u.Position,node.Position)>2.5f)Steer(u,node.Position-u.Position,4);
            }
        }
        private readonly List<Fallen> fallen=new List<Fallen>();
        private sealed class Fallen {public ArenaTeam Team;public ArenaLane Lane;public MinionRole Role;public Vector2 Position;public float Power,Health,Time;public bool Paid;public WildernessKind? Creature;}
        public VillageSystem GetVillage(ArenaTeam team)=>villages[(int)team];
        private Vector2 Base(ArenaTeam team)=>new Vector2(team==ArenaTeam.Lux?14:Width-14,Height*.5f);
        private int nextId,tick; private double accumulator;
        private int nextDropId;private readonly System.Random dropRandom,combatRandom,relicRandom;
        private readonly List<ArenaFieldDrop> drops=new List<ArenaFieldDrop>();
        public ReviewProjectileFeed ProjectileFeed {get;}=new ReviewProjectileFeed();
        public ReviewRewardFeed RewardFeed {get;}=new ReviewRewardFeed();
        void PlayerReceipt(BattleUnit u,string name,int gold=0,float xp=0,string effect="",float amount=0,int tier=0){
            if(!IsAuthoritative&&!AutonomousTraining&&u==Player)RewardFeed.Add(Time,name,gold,xp,effect,amount,tier);
        }
        public IReadOnlyList<ArenaFieldDrop> Drops {get;}
        private readonly List<ArenaRelicDrop> relicDrops=new List<ArenaRelicDrop>();
        public IReadOnlyList<ArenaRelicDrop> RelicDrops {get;}
        public int RemainingUnits(ArenaTeam team)=>units.Count(u=>u.Team==team&&u.State.Alive);
        private bool CoreAlive(ArenaTeam team)=>units.Any(u=>u.Team==team&&u.Core&&u.State.Alive);
        private bool CanRespawn(ArenaTeam team)=>Time<OfflineMatchRules.MatchLimit&&CoreAlive(team);
        public string EndReason {get;private set;}="";
        private float lastFactionDamage;
        private void Finish(ArenaTeam? winner,string reason){if(Finished)return;Winner=winner;EndReason=reason;Finished=true;waves.EndMatch(winner);drops.Clear();relicDrops.Clear();System.Array.Clear(recruitmentEnd,0,recruitmentEnd.Length);System.Array.Clear(recruitmentSite,0,recruitmentSite.Length);foreach(var u in units){u.Construction=null;u.RecallEnds=0;}}
        private void CheckElimination(Vector2? finalHit=null){
            if(Finished)return;int lux=RemainingUnits(ArenaTeam.Lux),ten=RemainingUnits(ArenaTeam.Tenebra);
            if(lux==0||ten==0){LastEliminationPosition=finalHit;Finish(lux==ten?(ArenaTeam?)null:lux==0?ArenaTeam.Tenebra:ArenaTeam.Lux,"elimination");}
        }
        private readonly IBattleNavigation navigation;
        private readonly bool sculptedRift;
        public IReadOnlyList<BattleUnit> Units {get;}
        public BattleUnit Player {get;}
        internal bool IsAuthoritative {get;}
        private readonly BattleUnit[] participants=new BattleUnit[10];
        private bool TeamHasHumanController(ArenaTeam team)=>IsAuthoritative||team==Player.Team&&!AutonomousTraining;
        private bool HumanControlled(BattleUnit unit)=>IsAuthoritative?unit.Kind==BattleTargetKind.Hero:unit==Player&&!AutonomousTraining;
        internal BattleUnit Participant(int slot)=>IsAuthoritative&&slot>=0&&slot<participants.Length?participants[slot]:null;
        public ArenaDifficulty Difficulty {get;}
        internal int MatchSeed {get;}
        internal Vector2? LastEliminationPosition {get;private set;}
        internal double GatheredWood {get;private set;}
        internal double GatheredStone {get;private set;}
        internal double GatheredGold {get;private set;}
        internal int HighestRelicTier {get;private set;}
        public bool AutonomousTraining {get;}
        public float Time=>tick*Step;
        public bool Finished {get;private set;}
        public ArenaTeam? Winner {get;private set;}
        public OfflineBattle(string hero,IBattleNavigation navigation=null,int seed=1,ArenaDifficulty difficulty=ArenaDifficulty.Normal,bool autonomousTraining=false,bool sculptedRift=false)
            :this(hero,navigation,seed,difficulty,autonomousTraining,null,sculptedRift){}
        internal OfflineBattle(string hero,IBattleNavigation navigation,int seed,ArenaDifficulty difficulty,bool autonomousTraining,ArenaDraftPick[] draft,bool sculptedRift=false){
            IsAuthoritative=draft!=null;this.sculptedRift=sculptedRift&&!IsAuthoritative;
            if(IsAuthoritative&&(autonomousTraining||!ArenaDraftRules.Valid(draft)))throw new ArgumentException("Invalid authoritative draft.");
            if(!Enum.IsDefined(typeof(ArenaDifficulty),difficulty))throw new ArgumentOutOfRangeException(nameof(difficulty));
            Difficulty=difficulty;MatchSeed=seed;AutonomousTraining=autonomousTraining;this.navigation=navigation;dropRandom=new System.Random(seed);combatRandom=new System.Random(unchecked(seed*397+17));relicRandom=new System.Random(unchecked(seed*7919+71));Drops=drops.AsReadOnly();RelicDrops=relicDrops.AsReadOnly();
            HeroKitCatalog.Get(hero);
            Units=units.AsReadOnly();
            foreach(var c in OriginalCover)cover.Add((new Vector2(c.x*Width,c.y*Height),c.z*Height,float.PositiveInfinity));
            var roster=IsAuthoritative?draft.Select(p=>p.Hero).ToArray():ArenaDraftRules.PracticeRoster(hero,seed);
            var lanes=new[]{ArenaLane.Top,ArenaLane.Mid,ArenaLane.Mid,ArenaLane.Bottom,ArenaLane.Bottom};
            foreach(ArenaTeam team in Enum.GetValues(typeof(ArenaTeam))){
                bool lux=team==ArenaTeam.Lux;
                for(int i=0;i<5;i++){
                    string id=roster[(lux?0:5)+i];
                    var u=Add(team,BattleTargetKind.Hero,new SkillActor(id),new Vector2(lux?17:Width-17,Height*.5f+(i-2)*5),lanes[i]);
                    if(lux&&i==0)Player=u;
                    if(IsAuthoritative){participants[(lux?0:5)+i]=u;var loadout=CovenantPaths.DefaultFor(id);if(CovenantPaths.TryResolve(loadout,out var bonus))ApplyCovenant(u,loadout,bonus);}
                    else if(!(lux&&i==0)&&i==2){u.Jungler=true;u.Tactic=ArenaTactic.WildernessMastery;}
                }
                foreach(ArenaLane lane in Enum.GetValues(typeof(ArenaLane)))Add(team,BattleTargetKind.Structure,new SkillActor(340),new Vector2(lux?35:Width-35,LaneY[(int)lane]),lane);
                Add(team,BattleTargetKind.Structure,new SkillActor(600),new Vector2(lux?14:Width-14,Height*.5f),ArenaLane.Mid,true);
                var village=new VillageSystem(team,waves,this);villages[(int)team]=village;
                float side=lux?1:-1,vertical=lux?1:-1;
                AddNode(team,Base(team)+new Vector2(side*12,vertical*12),VillageResourceKind.Wood,1800);
                AddNode(team,Base(team)+new Vector2(side*22,-vertical*13),VillageResourceKind.Stone,1200);
                AddNode(team,Base(team)+new Vector2(side*9,-vertical*10),VillageResourceKind.Food,96);
                AddNode(team,Base(team)+new Vector2(side*30,vertical*17),VillageResourceKind.Crystal,600);
                AddNode(team,Base(team)+new Vector2(side*34,-vertical*22),VillageResourceKind.Gold,900);
                for(int i=0;i<village.Members.Count;i++){
                    var member=village.Members[i];var pos=Base(team)+new Vector2((i-2.5f)*(lux?1:-1),1.5f);
                    var u=Add(team,BattleTargetKind.Villager,new SkillActor(200),pos,ArenaLane.Mid);u.Villager=member;
                }
            }
        }
        private BattleUnit Add(ArenaTeam team,BattleTargetKind kind,SkillActor state,Vector2 p,ArenaLane lane,bool core=false,bool temporary=false,MinionRole role=MinionRole.Infantry){
            state.Clock=Time;var u=new BattleUnit(++nextId,team,kind,state,p,lane,core,temporary,role);units.Add(u);byState.Add(state,u);return u;
        }
        private BattleUnit Find(SkillActor a)=>a!=null&&byState.TryGetValue(a,out var u)?u:null;
        private bool CoreOpen(ArenaTeam team)=>OfflineMatchRules.CoreOpen(units.Where(u=>u.Team==team&&u.Kind==BattleTargetKind.Structure&&!u.Core&&!u.Temporary&&!u.IsVillageBuilding).Select(u=>u.State.Alive));
        private bool Attackable(BattleUnit u)=>u.State.Alive&&u.State.Buff("untargetable",Time)<=0&&(!u.Core||CoreOpen(u.Team));
        private static bool Finite(Vector2 v)=>!float.IsNaN(v.x)&&!float.IsInfinity(v.x)&&!float.IsNaN(v.y)&&!float.IsInfinity(v.y);
        private bool Blocked(Vector2 p,float radius=1){
            if(!Finite(p)||p.x<2||p.y<2||p.x>Width-2||p.y>Height-2)return true;
            if(sculptedRift&&!SculptedRiftLayout.Contains(p,radius))return true;
            foreach(var c in cover)if(c.expires>Time&&Vector2.Distance(c.position,p)<c.radius+radius)return true;
            return false;
        }
        private bool Move(BattleUnit u,Vector2 direction,float distance){
            if(Finished||u==null||!u.State.CanMove(Time)||!Finite(direction)||direction.sqrMagnitude<.0025f||distance<=0)return false;
            u.RecallEnds=0;Vector2 p=u.Position,d=direction.normalized;int slices=Mathf.Max(1,Mathf.CeilToInt(distance/.35f));
            for(int i=0;i<slices;i++){var at=p+d*(distance/slices);if(Blocked(at)||(navigation!=null&&!navigation.CanTraverse(p,at)))break;p=at;}
            if(p==u.Position)return false;u.Position=p;return true;
        }
        private static float Dist(BattleUnit a,BattleUnit b)=>Vector2.Distance(a.Position,b.Position);
        private bool ClearSight(Vector2 from,Vector2 to){
            Vector2 d=to-from;float length=d.sqrMagnitude;if(length<.001f)return true;
            foreach(var c in cover){if(c.expires<=Time)continue;float at=Mathf.Clamp01(Vector2.Dot(c.position-from,d)/length);if((from+d*at-c.position).sqrMagnitude<c.radius*c.radius)return false;}
            return true;
        }
        private int ConcealmentZone(Vector2 p){if(sculptedRift)return SculptedRiftLayout.BrushAt(p);for(int i=0;i<Concealment.Length;i++){var c=Concealment[i];if(Vector2.Distance(p,new Vector2(c.x*Width,c.y*Height))<=c.z*Height)return i;}return -1;}
        public bool IsVisibleTo(ArenaTeam viewer,BattleUnit target){
            if(!ArenaDraftRules.ValidTeam(viewer)||target==null||Find(target.State)!=target||!target.State.Alive)return false;
            if(target.Team==viewer||Time>=OfflineMatchRules.MatchLimit||!CoreAlive(target.Team))return true;
            return IsPositionVisibleTo(viewer,target.Position,target.State.Buff("revealed",Time)>0);
        }
        public bool IsPositionVisibleTo(ArenaTeam viewer,Vector2 position,bool revealed=false){
            if(!ArenaDraftRules.ValidTeam(viewer)||!Finite(position)||position.x<0||position.x>Width||position.y<0||position.y>Height)return false;
            if(Time>=OfflineMatchRules.MatchLimit)return true;
            int zone=ConcealmentZone(position);
            foreach(var observer in units){if(observer.Team!=viewer||!observer.State.Alive)continue;
                float radius=(observer.Kind==BattleTargetKind.Hero?20:observer.Kind==BattleTargetKind.Structure?12:9)+observer.State.Buff("vision",Time);
                float distance=Vector2.Distance(observer.Position,position);if(distance>radius)continue;
                if(zone>=0&&!revealed&&distance>2.5f&&ConcealmentZone(observer.Position)!=zone)continue;
                if(ClearSight(observer.Position,position))return true;
            }return false;
        }
        public IReadOnlyList<SkillActor> Enemies(SkillActor actor,float radius,Vector2 aim){
            var a=Find(actor);if(a==null)return Array.Empty<SkillActor>();
            var list=units.Where(u=>u.Team!=a.Team&&Attackable(u)&&Dist(a,u)<=radius&&IsVisibleTo(a.Team,u)&&ClearSight(a.Position,u.Position)&&OfflineMatchRules.InAimCone(u.Position-a.Position,aim));
            return (aim.sqrMagnitude<.01f?list.OrderBy(u=>Dist(a,u)):list.OrderByDescending(u=>OfflineMatchRules.AimScore(u.Position-a.Position,aim))).ThenBy(u=>u.Id).Select(u=>u.State).ToArray();
        }
        public IReadOnlyList<SkillActor> Allies(SkillActor actor,float radius){
            var a=Find(actor);if(a==null)return Array.Empty<SkillActor>();
            return units.Where(u=>u.Team==a.Team&&u.Kind==BattleTargetKind.Hero&&u.State.Alive&&Dist(a,u)<=radius).OrderBy(u=>u.Id).Select(u=>u.State).ToArray();
        }
        private BattleUnit projectileCaster;
        private Vector2 projectileFrom,projectileTo;
        private bool projectileCaptured;

        private bool TryHeroCast(BattleUnit caster,SkillSlot slot,Vector2 aim){
            var actor=caster.State;
            if(IsAuthoritative||actor.Kit==null||(int)slot<0||(int)slot>(int)SkillSlot.Ultimate||
                !SkillCueCatalog.TryGet(actor.Kit.Skill(slot).Id,out var cue)||
                !(cue.Shape==SkillCueShape.Bolt||cue.Id=="question_sigil"))
                return actor.TryCast(this,slot,aim,Time,!Finished);
            projectileCaster=caster;
            projectileCaptured=false;
            try{
                bool cast=actor.TryCast(this,slot,aim,Time,!Finished);
                if(cast&&projectileCaptured)ProjectileFeed.Add(actor.Kit.Id,projectileFrom,projectileTo,Time,true);
                return cast;
            }finally{
                projectileCaster=null;
                projectileCaptured=false;
            }
        }
        public bool Hit(SkillActor actor,SkillActor target,float damage){
            var caster=projectileCaster;
            var victim=caster!=null&&caster.State==actor&&!projectileCaptured?Find(target):null;
            bool visible=victim!=null&&IsVisibleTo(Player.Team,caster)&&IsVisibleTo(Player.Team,victim);
            var from=visible?caster.Position:Vector2.zero;
            var to=visible?victim.Position:Vector2.zero;
            bool hit=ResolveHit(actor,target,damage,false);
            if(hit&&visible){projectileFrom=from;projectileTo=to;projectileCaptured=true;}
            return hit;
        }
        private bool ResolveHit(SkillActor actor,SkillActor target,float damage,bool basic){
            var a=Find(actor);var t=Find(target);
            if(Finished||a==null||t==null||!actor.Alive||a.Team==t.Team||!Attackable(t)||float.IsNaN(damage)||float.IsInfinity(damage)||damage<=0)return false;
            if(target.Buff("invulnerable",Time)>0)return false;
            if(basic&&actor.Buff("blind",Time)>0)return false;
            a.RecallEnds=0;t.RecallEnds=0;if(a.Kind==BattleTargetKind.Hero)actor.Set("revealed",1,Time+2,Time);
            float n=OfflineMatchRules.Damage(Mathf.Clamp(damage+a.RelicStats.Attack,0,300),a.Gear.Contains("blade"),t.Gear.Contains("armor")&&!a.Gear.Contains("sealbreaker"));
            if(t.Gear.Contains("armor")&&a.Gear.Contains("sealbreaker"))n*=.94f;
            bool critical=basic&&a.Gear.Contains("precision")&&combatRandom.NextDouble()<.2;
            if(critical)n*=1.5f;
            if(basic&&a.Gear.Contains("giantbane")&&t.Kind==BattleTargetKind.Hero)n+=Mathf.Min(20,t.State.MaxHealth*.035f);
            if(t.Gear.Contains("aegis")&&n>=50)n*=.8f;
            n*=1-Mathf.Clamp(t.RelicStats.Block+t.RelicStats.Mitigation+t.CovenantBonus.Mitigation,0,.42f);
            n*=1+a.CovenantBonus.Damage;
            n*=1-Mathf.Clamp(actor.Buff("weaken",Time),0,.3f);n*=1+Mathf.Clamp(actor.Buff("fury",Time),0,.3f);
            n*=1-Mathf.Clamp(target.Buff("guard",Time),0,.4f);n*=1+Mathf.Clamp(target.Buff("vulnerable",Time),0,.2f);
            if(target.Kit?.Id=="phan")n*=1-.04f*t.ResolveStacks;
            if(actor.Kit?.Id=="jawo"&&Time-a.RhythmAt<=4)n*=1+.03f*a.RhythmStacks;
            if(t.Kind==BattleTargetKind.Minion)n*=1-Mathf.Clamp01(MinionCombatRules.Stats(t.Role).Defense-target.Buff("armor_break",Time));
            float actual=target.Absorb(n,Time);float priorHp=target.Health;
            if(n>0&&a.Kind==BattleTargetKind.Hero&&t.Kind==BattleTargetKind.Hero){
                t.RecentHeroDamage[a.Id]=Time;
                foreach(var tower in ActiveTowers(t.Team))if(Dist(tower,t)<=10&&Dist(tower,a)<=10){tower.AggressorId=a.Id;tower.AggroUntil=Time+3;}
            }
            if(t.Villager!=null){t.Villager.Damage(actual);target.Health=t.Villager.Health;
                if(!target.Alive){if(!IsAuthoritative)DropWorkerCargo(a,t);t.ClearCargo();t.WorkerOrder=VillageWorkerOrder.Gather;t.Construction=null;}
            }
            else target.Health=Mathf.Max(0,target.Health-actual);
            if(!IsAuthoritative&&actor.Kit!=null&&n>0&&basic&&actor.Kit.BasicRange>=8f&&IsPositionVisibleTo(Player.Team,a.Position)&&IsPositionVisibleTo(Player.Team,t.Position))
                ProjectileFeed.Add(actor.Kit.Id,a.Position,t.Position,Time,false);
            float hpDamage=Mathf.Max(0,priorHp-target.Health);a.DamageDealt+=hpDamage;t.DamageTaken+=hpDamage;if(hpDamage>0){lastFactionDamage=Time;if(critical)t.CriticalHitSequence++;
                if(HumanOffline&&t.Team==Player.Team&&(t.Core||t.Villager!=null)&&Time>=nextAlert){AlertPosition=t.Position;AlertUntil=Time+2;AlertSequence++;nextAlert=Time+2;}
            }
            // Offline villagers defend themselves only after actual hostile damage.
            // A distant attacker never causes a worker to abandon its assigned job.
            if(!IsAuthoritative&&hpDamage>0&&t.Villager!=null&&target.Alive&&
                (a.Kind==BattleTargetKind.Hero||a.Kind==BattleTargetKind.Minion)){
                t.VillageThreatId=a.Id;t.VillageThreatUntil=Time+5f;
            }
            if(hpDamage>0&&a.Gear.Contains("withering_thorn")&&t.Kind==BattleTargetKind.Hero)target.Set("antiheal",.35f,Time+4,Time);
            if(basic&&t.Kind!=BattleTargetKind.Structure&&t.Kind!=BattleTargetKind.Villager)actor.Heal(hpDamage*((a.Gear.Contains("renewal")?.15f:0)+a.CovenantBonus.Lifesteal));
            if(actor.Kit?.Id=="mitch")target.Set("vulnerable",.1f,Time+3,Time);
            if(actor.Kit?.Id=="quin"&&Time>=a.TrailReady&&n>0){target.Set("revealed",1,Time+6,Time);a.TrailReady=Time+8;}
            if(actor.Kit?.Id=="jawo"&&n>0&&Time-a.RhythmAt>=.39f){a.RhythmStacks=Time-a.RhythmAt>4?1:Math.Min(5,a.RhythmStacks+1);a.RhythmAt=Time;}
            if(target.Kit?.Id=="trudice"&&hpDamage>0)actor.Health=Mathf.Max(1,actor.Health-hpDamage*Mathf.Clamp(target.Buff("reflect",Time),0,.3f));
            if(!target.Alive){
                if(!IsAuthoritative&&t.Kind==BattleTargetKind.Minion&&!t.RevivedMinion&&!t.Temporary)RewardUnitDefeat(a,t);
                else if(a.Kind==BattleTargetKind.Hero&&t.Kind!=BattleTargetKind.Villager&&!t.RevivedMinion){int beforeGold=a.Gold;float xp=t.Kind==BattleTargetKind.Hero?90:t.Kind==BattleTargetKind.Structure?65:16;a.Gold=Mathf.Min(9999,a.Gold+(t.Kind==BattleTargetKind.Hero?OfflineMatchRules.KillGold(t.ConsecutiveDeaths,t.KillStreak):t.Kind==BattleTargetKind.Structure?45:22));GainXp(a,xp);a.EarnedFeedbackSequence++;PlayerReceipt(a,t.Kind==BattleTargetKind.Hero?"HERO DEFEATED":t.Kind==BattleTargetKind.Structure?"STRUCTURE DEFEATED":"MINION DEFEATED",a.Gold-beforeGold,xp);}
                if(t.Kind==BattleTargetKind.Hero){
                    int defeatedStreak=t.KillStreak;
                    t.Deaths++;t.ConsecutiveDeaths++;t.KillStreak=0;t.RespawnAt=Time+OfflineMatchRules.RespawnDelay(Time);
                    if(a.Kind==BattleTargetKind.Hero){
                        a.Kills++;a.KillStreak++;a.ConsecutiveDeaths=0;
                        if(a==Player){
                            playerChain=Time-lastPlayerKill<=8?playerChain+1:1;lastPlayerKill=Time;
                            if(defeatedStreak>=3)PublishMilestone("SHUTDOWN");
                            else if(a.KillStreak>=5)PublishMilestone("RAMPAGE");
                            else if(playerChain==2)PublishMilestone("DOUBLE KILL");
                        }
                    }
                    if(t==Player){lastPlayerKill=float.NegativeInfinity;playerChain=0;}
                    foreach(var contribution in t.RecentHeroDamage){
                        if(contribution.Key==a.Id||Time-contribution.Value>OfflineMatchRules.AssistWindow)continue;
                        var helper=units.FirstOrDefault(v=>v.Id==contribution.Key&&v.Team==a.Team&&v.Kind==BattleTargetKind.Hero);
                        if(helper!=null){int beforeGold=helper.Gold;helper.Assists++;helper.Gold=Mathf.Min(9999,helper.Gold+OfflineMatchRules.AssistGold);helper.EarnedFeedbackSequence++;PlayerReceipt(helper,"ASSIST",helper.Gold-beforeGold);}
                    }
                    t.RecentHeroDamage.Clear();
                }
                if(t.Kind==BattleTargetKind.Minion&&!t.RevivedMinion){
                    if(fallen.Count>=240)fallen.RemoveAt(0);
                    fallen.Add(new Fallen{Team=t.Team,Lane=t.Lane,Role=t.Role,Position=t.Position,Power=t.Power,Health=t.State.MaxHealth,Time=Time,Paid=t.PaidMinion,Creature=t.RecruitedCreature});
                }
                if(t.Kind==BattleTargetKind.Minion&&!t.RevivedMinion||t.Kind==BattleTargetKind.Structure&&!t.Temporary)
                    villages[(int)a.Team]?.EnemyDefeated(t.Kind==BattleTargetKind.Structure);
                if(t.Core){waves.CoreDestroyed(t.Team);PublishMilestone(t.Team==Player.Team?"OUR CORE BREACHED":"CORE BREACHED");}
                else if(t.Kind==BattleTargetKind.Structure&&!t.Temporary&&!t.IsVillageBuilding){
                    waves.TowerDestroyed(t.Team);
                    if(!IsAuthoritative&&!AutonomousTraining)
                        SpawnResourcePouch(a.Team,t.Position,"gold",12,"siege-cache","Tower Siege Cache",priority:2);
                }
                if(a.Kind==BattleTargetKind.Hero&&!t.Temporary&&!t.RevivedMinion&&t.Kind!=BattleTargetKind.Villager&&(IsAuthoritative||!t.PaidMinion&&!t.RecruitedCreature.HasValue))RollDrop(a,t);
                CheckElimination(t.Position);
            }
            return true;
        }
        private void RewardUnitDefeat(BattleUnit attacker,BattleUnit defeated){
            bool creature=defeated.RecruitedCreature.HasValue;
            bool soldier=defeated.PaidMinion&&!creature;
            var recipient=attacker.Kind==BattleTargetKind.Hero?attacker:units
                .Where(u=>u.Team==attacker.Team&&u.Kind==BattleTargetKind.Hero&&u.State.Alive&&Dist(u,defeated)<=12)
                .OrderBy(u=>Dist(u,defeated)).ThenBy(u=>u.Id).FirstOrDefault();
            if(soldier)SpawnResourcePouch(attacker.Team,defeated.Position,"gold",6,"soldier-pouch","Soldier Supply Pouch");
            if(recipient==null)return;
            int gold=soldier?0:creature?8:attacker==recipient?22:10;
            int xp=soldier||creature?20:16;
            int before=recipient.Gold;
            recipient.Gold=Mathf.Min(9999,before+gold);
            GainXp(recipient,xp);
            recipient.EarnedFeedbackSequence++;
            PlayerReceipt(recipient,soldier?"SOLDIER DEFEATED":creature?"SUMMON DEFEATED":"MINION DEFEATED",recipient.Gold-before,xp);
        }
        private void DropWorkerCargo(BattleUnit attacker,BattleUnit worker){
            // Select the largest eligible cargo stack. Food and crystal stay out of raid rewards.
            string resource="wood";double cargo=worker.CargoWood;
            if(worker.CargoGold>cargo){resource="gold";cargo=worker.CargoGold;}
            if(worker.CargoStone>cargo){resource="stone";cargo=worker.CargoStone;}
            int amount=(int)Math.Floor(cargo*.3+1e-6);
            if(amount>0)SpawnResourcePouch(attacker.Team,worker.Position,resource,amount,"worker-cargo","Dropped Villager Cargo");
        }
        private bool SpawnResourcePouch(ArenaTeam team,Vector2 position,string resource,int amount,string id,string name,int priority=0){
            if(!MakeFieldDropRoom(priority))return false;
            var item=new ArenaPickupDefinition(id,name,resource,null,1,1,amount,0);
            drops.Add(new ArenaFieldDrop(++nextDropId,item,position,team,Time,priority:priority));
            return true;
        }
        private bool MakeFieldDropRoom(int priority){
            if(drops.Count<ArenaPickupCatalog.Limit&&drops.Count+relicDrops.Count<36)return true;
            if(priority==0)return false;
            int replacement=-1;
            for(int i=0;i<drops.Count;i++){
                if(drops[i].Priority>=priority)continue;
                if(replacement<0||drops[i].Priority<drops[replacement].Priority)replacement=i;
            }
            if(replacement<0)return false;
            drops.RemoveAt(replacement);
            return true;
        }
        private void RollDrop(BattleUnit killer,BattleUnit target){
            string source=target.Kind==BattleTargetKind.Hero?"hero":target.Kind==BattleTargetKind.Structure?"tower":"unit";
            double chance=source=="hero"?.43:source=="tower"?.65:.17;
            if(source=="hero"){
                killer.HeroKillHistory.TryGetValue(target.Id,out int repeat);killer.HeroKillHistory[target.Id]=repeat+1;
                if(repeat<2)RollRelic(killer,target.Position,.45f,"hero");
            }
            if(dropRandom.NextDouble()<chance)SpawnDrop(killer,target.Position,false);
        }
        private void SpawnDrop(BattleUnit killer,Vector2 position,bool boss){
            var item=ArenaPickupCatalog.Roll(killer.State.Kit.Id,killer.State.Level,dropRandom.NextDouble,boss);
            if(drops.Count>=ArenaPickupCatalog.Limit||drops.Count+relicDrops.Count>=36)return;
            drops.Add(new ArenaFieldDrop(++nextDropId,item,position,killer.Team,Time));
        }
        private WildernessCamp FindCamp(BattleUnit hero,Vector2 aim,float range)=>wilderness.Camps.Where(c=>c.Alive&&Vector2.Distance(hero.Position,c.Position)<=range&&ClearSight(hero.Position,c.Position)&&OfflineMatchRules.InAimCone(c.Position-hero.Position,aim)).OrderBy(c=>Vector2.Distance(hero.Position,c.Position)).ThenBy(c=>c.Id).FirstOrDefault();
        private bool HitCamp(BattleUnit hero,WildernessCamp camp,float range,float damage){
            if(Finished||hero==null||!hero.State.Alive||hero.State.Kit==null||camp==null||IsAuthoritative&&!IsPositionVisibleTo(hero.Team,camp.Position)||!ClearSight(hero.Position,camp.Position)||!wilderness.TryHit(camp.Id,hero.Id,hero.Position,range,damage,out bool defeated))return false;
            hero.AttackFacing=(camp.Position-hero.Position).normalized;
            hero.RecallEnds=0;hero.State.Set("revealed",1,Time+2,Time);
            if(defeated){
                hero.EarnedFeedbackSequence++;
                int beforeGold=hero.Gold;float earnedXp=(camp.Boss?90:35)*(1+hero.CovenantBonus.NeutralReward);
                var a=hero.State;hero.Gold=Mathf.Min(9999,hero.Gold+Mathf.RoundToInt((camp.Boss?90:30)*(1+hero.CovenantBonus.NeutralReward)));GainXp(hero,earnedXp);
                switch(camp.Kind){
                    case WildernessKind.AzureStag:a.Mana=Mathf.Min(a.MaxMana,a.Mana+25);a.Set("cooldown",.15f,Time+45,Time);break;
                    case WildernessKind.CrimsonWolf:a.Set("fury",.12f,Time+45,Time);break;
                    case WildernessKind.EmeraldSerpent:a.Set("regen",1.5f,Time+40,Time);break;
                    case WildernessKind.GoldenScarab:hero.Gold=Mathf.Min(9999,hero.Gold+60);break;
                    case WildernessKind.StoneGolem:a.Set("guard",.12f,Time+40,Time);break;
                    case WildernessKind.RiverSpirit:a.Set("vision",8,Time+40,Time);break;
                    case WildernessKind.WindFalcon:a.Set("haste",.12f,Time+40,Time);break;
                    case WildernessKind.AncientSentinel:case WildernessKind.ColossalGuardian:
                        foreach(var ally in units.Where(u=>u.Team==hero.Team&&u.Kind==BattleTargetKind.Hero&&u.State.Alive)){int allyGold=ally.Gold;ally.Gold=Mathf.Min(9999,ally.Gold+35);GainXp(ally,45);if(ally==hero)earnedXp+=45;else PlayerReceipt(ally,"TEAM BOSS BONUS",ally.Gold-allyGold,45);if(camp.Kind==WildernessKind.AncientSentinel)ally.State.AddTemporaryShield(20,Time+12,Time);}
                        if(camp.Kind==WildernessKind.ColossalGuardian)waves.EmpowerSiege(hero.Team,2);break;
                }
                if(!IsAuthoritative&&!camp.Boss){
                    var contracts=creatureContracts[(int)hero.Team];
                    if(AutonomousTraining){contracts.Add(camp.Kind);}
                    else if(!contracts.Contains(camp.Kind)&&!drops.Any(d=>d.Team==hero.Team&&d.CreatureContract==camp.Kind)
                        &&MakeFieldDropRoom(2)){
                        var contract=new ArenaPickupDefinition("creature-contract",camp.Kind+" Contract","contract",null,1,1,1,0);
                        drops.Add(new ArenaFieldDrop(++nextDropId,contract,camp.Position,hero.Team,Time,camp.Kind,priority:2));
                    }
                }
                PlayerReceipt(hero,camp.Kind.ToString(),hero.Gold-beforeGold,earnedXp);
                if(hero==Player)PublishResource(camp.Position,"Gold",hero.Gold-beforeGold);
                RollRelic(hero,camp.Position,camp.Boss?.65f:.4f,camp.Boss?"boss":"buff");
                if(!IsAuthoritative&&!AutonomousTraining&&hero==Player&&camp.Boss)SpawnPracticeCache(hero,camp.Position);
                if(camp.Boss&&!IsAuthoritative||dropRandom.NextDouble()<(camp.Boss?.92:.48))SpawnDrop(hero,camp.Position,camp.Boss);
            }return true;
        }
        private void AdvanceWilderness(){
            wilderness.Advance(Time);
            foreach(var camp in wilderness.Camps){if(!camp.Alive||camp.LastAttackerId==0)continue;
                var u=units.FirstOrDefault(x=>x.Id==camp.LastAttackerId&&x.Kind==BattleTargetKind.Hero&&x.State.Alive);
                if(u==null||!ClearSight(camp.Position,u.Position)||!wilderness.TryRetaliate(camp.Id,u.Id,u.Position,out float damage)||u.State.Buff("invulnerable",Time)>0)continue;
                var a=u.State;u.RecallEnds=0;float prior=a.Health;
                float n=OfflineMatchRules.Damage(damage,false,u.Gear.Contains("armor"))*(1-Mathf.Clamp(a.Buff("guard",Time),0,.4f));
                a.Health=Mathf.Max(0,a.Health-a.Absorb(n,Time));u.DamageTaken+=prior-a.Health;
                if(!a.Alive){u.Deaths++;u.KillStreak=0;u.RespawnAt=Time+OfflineMatchRules.RespawnDelay(Time);u.RecentHeroDamage.Clear();CheckElimination(u.Position);}
                if(Finished)return;
            }
        }
        public bool AttackNeutralPlayer(int campId)=>campId>0&&Basic(Player,Vector2.zero,null,campId);
        private void RollRelic(BattleUnit hero,Vector2 position,float quality,string source){
            if(relicDrops.Count>=ArenaRelicCatalog.GroundLimit||drops.Count+relicDrops.Count>=36)return;
            var own=villages[(int)hero.Team];var foe=villages[1-(int)hero.Team];bool behind=own.Wood+own.Gold+own.Stone+80<foe.Wood+foe.Gold+foe.Stone;
            bool hunt=!CoreAlive(ArenaTeam.Lux)||!CoreAlive(ArenaTeam.Tenebra)||Time>=OfflineMatchRules.MatchLimit;
            var item=ArenaRelicCatalog.Roll(hero.State.Kit.Id,hero.State.Level,quality,source,hunt,behind,relicRandom.NextDouble);
            if((item==null||item.Consumable)&&!IsAuthoritative&&hero==Player&&source=="boss")ArenaRelicCatalog.TryGet(hero.State.Kit.Id+"-weapon-t"+ArenaRelicCatalog.DropTier(hero.State.Level,quality,hunt,behind),out item);
            if(item!=null)relicDrops.Add(new ArenaRelicDrop(++nextDropId,item,position,Time,IsAuthoritative?(ArenaTeam?)null:hero.Team));
        }
        private void SpawnPracticeCache(BattleUnit hero,Vector2 position){
            if(relicDrops.Count>=ArenaRelicCatalog.GroundLimit||drops.Count+relicDrops.Count>=36)return;
            int tier=hero.State.Level>=12?3:hero.State.Level>=5?2:1;
            if(ArenaRelicCatalog.TryGetPractice(hero.State.Kit.Id+"-practice-cache-t"+tier,out var item))
                relicDrops.Add(new ArenaRelicDrop(++nextDropId,item,position,Time,hero.Team));
        }
        public bool CanOpenPracticeCache(int index)=>!IsAuthoritative&&!AutonomousTraining&&!Finished&&Player.State.Alive&&index>=0&&index<practiceVault.Count&&practiceVault[index].Slot=="cache"&&practiceVault[index].Hero==Player.State.Kit.Id&&relicDrops.Count<ArenaRelicCatalog.GroundLimit&&drops.Count<ArenaPickupCatalog.Limit&&drops.Count+relicDrops.Count<=34;
        public bool OpenPracticeCache(int index){
            if(!CanOpenPracticeCache(index))return false;var cache=practiceVault[index];var hero=Player;
            var slots=new[]{"weapon","shield","armor","boots","jewel"};int max=hero.State.Level>=12?4:hero.State.Level>=9?3:hero.State.Level>=6?2:hero.State.Level>=3?1:0;
            string slot=slots[relicRandom.Next(max+1)];int tier=Mathf.Min(cache.Tier,hero.State.Level>=9?3:hero.State.Level>=5?2:1);
            int coinTier=hero.State.Level>=9?3:hero.State.Level>=4?2:1;
            if(!ArenaRelicCatalog.TryGet(hero.State.Kit.Id+"-"+slot+"-t"+tier,out var gear)||!ArenaPickupCatalog.TryGet("u-gold-2-t"+coinTier,out var gold))return false;
            var left=hero.Position+Vector2.left*.9f;var right=hero.Position+Vector2.right*.9f;
            if(Blocked(left)||!ClearSight(hero.Position,left))left=hero.Position;if(Blocked(right)||!ClearSight(hero.Position,right))right=hero.Position;
            practiceVault.RemoveAt(index);relicDrops.Add(new ArenaRelicDrop(++nextDropId,gear,left,Time,hero.Team));
            drops.Add(new ArenaFieldDrop(++nextDropId,gold,right,hero.Team,Time));PlayerReceipt(hero,"TREASURE CACHE OPENED");hero.EarnedFeedbackSequence++;return true;
        }
        public const int PracticeVaultCapacity=20;
        private readonly List<ArenaRelicDefinition> practiceVault=new List<ArenaRelicDefinition>();
        public IReadOnlyList<ArenaRelicDefinition> PracticeVault=>practiceVault.AsReadOnly();
        public bool CollectPlayerRelic(int id){
            if(IsAuthoritative)return CollectRelic(Player,id);
            if(Finished||AutonomousTraining||!Player.State.Alive)return false;
            var d=relicDrops.Find(x=>x.Id==id);
            if(d==null||Time-d.SpawnedAt>=ArenaRelicCatalog.Lifetime||d.Item.Hero!=Player.State.Kit.Id||d.OwnerTeam.HasValue&&d.OwnerTeam.Value!=Player.Team||Vector2.Distance(Player.Position,d.Position)>ArenaRelicCatalog.Radius||!ClearSight(Player.Position,d.Position))return false;
            if(practiceVault.Count>=PracticeVaultCapacity)return false;
            practiceVault.Add(d.Item);relicDrops.Remove(d);PlayerReceipt(Player,"BACKPACK ITEM",0,0,"stored",0,d.Item.Tier);Player.EarnedFeedbackSequence++;Player.RelicFeedbackSequence++;return true;
        }
        private int FindQuickPotion(string slot){
            if(slot!="health"&&slot!="mana")return -1;
            int best=-1;for(int i=0;i<practiceVault.Count;i++){var item=practiceVault[i];if(item.Consumable&&item.Slot==slot&&(best<0||item.Amount>practiceVault[best].Amount))best=i;}return best;
        }
        public int CountPracticePotions(string slot){
            if(IsAuthoritative||slot!="health"&&slot!="mana")return 0;
            int count=0;foreach(var item in practiceVault)if(item.Consumable&&item.Slot==slot)count++;return count;
        }
        public bool CanUseQuickPracticePotion(string slot)=>!IsAuthoritative&&!Finished&&!AutonomousTraining&&Player.State.Alive&&FindQuickPotion(slot)>=0&&(slot=="health"?Player.State.Health<Player.State.MaxHealth:Player.State.Mana<Player.State.MaxMana);
        public bool UseQuickPracticePotion(string slot)=>CanUseQuickPracticePotion(slot)&&UsePracticeBag(FindQuickPotion(slot));
        public bool UsePracticeBag(int index){
            if(IsAuthoritative||Finished||AutonomousTraining||!Player.State.Alive||index<0||index>=practiceVault.Count)return false;var item=practiceVault[index];if(item.Slot=="cache")return OpenPracticeCache(index);if(!item.Consumable)return EquipPracticeVault(index);
            var a=Player.State;float before=item.Slot=="health"?a.Health:a.Mana;if(item.Slot=="health")a.Heal(item.Amount);else a.Mana=Mathf.Min(a.MaxMana,a.Mana+item.Amount);if((item.Slot=="health"?a.Health:a.Mana)<=before)return false;practiceVault.RemoveAt(index);PlayerReceipt(Player,"POTION USED",0,0,item.Slot,(item.Slot=="health"?a.Health:a.Mana)-before);Player.PickupFeedbackSequence++;Player.LastPickupFeedbackEffect=item.Slot;return true;
        }
        public bool DepositPracticeItem(int index,OfflinePracticeWarehouse bank){if(IsAuthoritative||AutonomousTraining||!CanShopPlayer||bank==null||index<0||index>=practiceVault.Count)return false;var item=practiceVault[index];if(!bank.TryDeposit(item))return false;practiceVault.RemoveAt(index);return true;}
        public bool WithdrawPracticeItem(int index,OfflinePracticeWarehouse bank){if(IsAuthoritative||AutonomousTraining||!CanShopPlayer||bank==null||practiceVault.Count>=PracticeVaultCapacity||index<0||index>=bank.Items.Count||bank.Items[index].Hero!=Player.State.Kit.Id)return false;if(!bank.TryWithdraw(index,out var item))return false;practiceVault.Add(item);return true;}
        private int DuplicatePracticeItem(int index){
            if(index<0||index>=practiceVault.Count)return -1;var item=practiceVault[index];
            if(item.Consumable||item.Tier>=4)return -1;
            for(int i=0;i<practiceVault.Count;i++)if(i!=index&&practiceVault[i].Id==item.Id)return i;return -1;
        }
        public bool CanForgePracticeItem(int index)=>!IsAuthoritative&&!AutonomousTraining&&CanShopPlayer&&DuplicatePracticeItem(index)>=0;
        public bool ForgePracticeItem(int index){
            if(!CanForgePracticeItem(index))return false;int second=DuplicatePracticeItem(index);var item=practiceVault[index];
            if(!ArenaRelicCatalog.TryGet(item.Hero+"-"+item.Slot+"-t"+(item.Tier+1),out var upgraded))return false;
            practiceVault.RemoveAt(Math.Max(index,second));practiceVault.RemoveAt(Math.Min(index,second));practiceVault.Add(upgraded);return true;
        }
        public bool UnequipPracticeItem(string slot){if(IsAuthoritative||AutonomousTraining||!CanShopPlayer||practiceVault.Count>=PracticeVaultCapacity||slot==null||!Player.RelicSlots.TryGetValue(slot,out var item))return false;Player.RelicSlots.Remove(slot);practiceVault.Add(item);RefreshRelicEquipment(Player);return true;}
        public bool TryNearbyLoot(out string label,bool collect=false){
            label="";if(IsAuthoritative||Finished||AutonomousTraining||!Player.State.Alive)return false;
            foreach(var d in relicDrops.Where(x=>x.Item.Hero==Player.State.Kit.Id&&(!x.OwnerTeam.HasValue||x.OwnerTeam.Value==Player.Team)&&Time-x.SpawnedAt<ArenaRelicCatalog.Lifetime&&Vector2.Distance(Player.Position,x.Position)<=ArenaRelicCatalog.Radius&&ClearSight(Player.Position,x.Position)).OrderBy(x=>Vector2.Distance(Player.Position,x.Position)).ThenBy(x=>x.Id).ToArray()){
                if(practiceVault.Count>=PracticeVaultCapacity)break;label=d.Item.Name+" • T"+d.Item.Tier;if(!collect||CollectPlayerRelic(d.Id))return true;
            }
            foreach(var d in drops.Where(x=>ArenaPickupCatalog.Eligible(x,Player.State.Kit.Id,Player.State.Level,Player.Team,Player.Position,Time)&&ClearSight(Player.Position,x.Position)&&PickupHasEffect(Player,x.Item)).OrderBy(x=>Vector2.Distance(Player.Position,x.Position)).ThenBy(x=>x.Id).ToArray()){
                label=d.Item.Name+" • T"+d.Item.Tier;if(!collect||CollectPlayerPickup(d.Id))return true;
            }label="";return false;
        }
        public bool EquipPracticeVault(int index){
            if(IsAuthoritative||AutonomousTraining||!CanShopPlayer||index<0||index>=practiceVault.Count)return false;
            var item=practiceVault[index];var u=Player;
            if(item.Consumable||item.Hero!=u.State.Kit.Id)return false;
            u.RelicSlots.TryGetValue(item.Slot,out var previous);
            practiceVault.RemoveAt(index);if(previous!=null)practiceVault.Add(previous);
            ApplyRelicEquipment(u,item);return true;
        }
        private bool CollectRelic(BattleUnit u,int id){
            if(Finished||!u.State.Alive||u.State.Kit==null)return false;
            var d=relicDrops.Find(x=>x.Id==id);if(d==null||Time-d.SpawnedAt>=ArenaRelicCatalog.Lifetime||d.Item.Hero!=u.State.Kit.Id||d.OwnerTeam.HasValue&&d.OwnerTeam.Value!=u.Team||Vector2.Distance(u.Position,d.Position)>ArenaRelicCatalog.Radius)return false;
            var a=u.State;var item=d.Item;if(item.Slot=="cache")return false;
            if(item.Consumable){float before=item.Slot=="health"?a.Health:a.Mana;if(item.Slot=="health")a.Heal(item.Amount);else a.Mana=Mathf.Min(a.MaxMana,a.Mana+item.Amount);if((item.Slot=="health"?a.Health:a.Mana)<=before)return false;}
            else{
                if(u.RelicSlots.TryGetValue(item.Slot,out var previous)&&previous.Tier>=item.Tier)return false;
                ApplyRelicEquipment(u,item);
            }
            PlayerReceipt(u,"RELIC "+item.Slot,0,0,item.Consumable?"used":"equipped",0,item.Tier);
            relicDrops.Remove(d);u.EarnedFeedbackSequence++;u.RelicFeedbackSequence++;return true;
        }
        private void ApplyRelicEquipment(BattleUnit u,ArenaRelicDefinition item){
            u.RelicSlots[item.Slot]=item;RefreshRelicEquipment(u);
            if(u==Player)HighestRelicTier=Math.Max(HighestRelicTier,item.Tier);
        }
        private void RefreshRelicEquipment(BattleUnit u){
            var a=u.State;var old=u.RelicStats;var current=new ArenaRelicStats();foreach(var entry in u.RelicSlots.Values)current.Add(entry.Stats);u.RelicStats=current;
            a.MaxHealth+=current.Hp-old.Hp;a.Health=Mathf.Clamp(a.Health+current.Hp-old.Hp,1,a.MaxHealth);
            a.MaxMana+=current.Mana-old.Mana;a.Mana=Mathf.Clamp(a.Mana+current.Mana-old.Mana,0,a.MaxMana);
            a.ShieldCapacity=105+current.ShieldMax;a.PickupShield(Mathf.Max(0,current.ShieldMax-old.ShieldMax),Time);
            a.EquipmentCooldown=(u.Gear.Contains("wisdom")?.12f:0)+current.Cooldown;
        }
        private static bool PickupHasEffect(BattleUnit u,ArenaPickupDefinition item){
            var s=u.State;return item.Effect=="health"?s.Health<s.MaxHealth:item.Effect=="mana"?s.Mana<s.MaxMana:item.Effect=="xp"?s.Level<15:true;
        }
        public bool CollectPlayerPickup(int id){
            if(!IsAuthoritative){var d=drops.Find(x=>x.Id==id);if(d==null||!ClearSight(Player.Position,d.Position))return false;}
            return CollectPickup(Player,id);
        }
        private bool CollectPickup(BattleUnit u,int id){
            if(Finished||!u.State.Alive||u.State.Kit==null)return false;
            var d=drops.Find(x=>x.Id==id);var s=u.State;
            if(!ArenaPickupCatalog.Eligible(d,s.Kit.Id,s.Level,u.Team,u.Position,Time))return false;
            var item=d.Item;float v=item.Value,amount=0;
            switch(item.Effect){
                case "contract":
                    if(d.CreatureContract.HasValue&&creatureContracts[(int)u.Team].Add(d.CreatureContract.Value)){
                        amount=1;PlayerReceipt(u,"RECRUITMENT UNLOCK: "+d.CreatureContract.Value);
                    }
                    break;
                case "health":float hp=s.Health;s.Heal(v);amount=s.Health-hp;break;
                case "mana":amount=Mathf.Max(0,Mathf.Min(v,s.MaxMana-s.Mana));s.Mana+=amount;break;
                case "shield":amount=s.PickupShield(v,Time);break;
                case "xp":if(s.Level<15){amount=Mathf.Round(v);GainXp(u,amount);}break;
                case "wood":case "gold":case "stone":amount=(float)villages[(int)u.Team].CreditPickup(item.Effect,Mathf.Round(v));break;
                case "cooldown":amount=s.ReduceActiveCooldowns(v/1000,Time);break;
                case "haste":case "fury":case "guard":case "regen":if(s.ExtendPickupBuff(item.Effect,v,item.Duration,Time))amount=v;break;
            }
            if(amount<=0)return false;PlayerReceipt(u,"FIELD PICKUP",0,item.Effect=="xp"?amount:0,item.Effect=="xp"?"":item.Effect,item.Effect=="xp"?0:amount);drops.Remove(d);u.LastPickupFeedbackEffect=item.Effect;u.EarnedFeedbackSequence++;u.PickupFeedbackSequence++;return true;
        }
        private void CollectNearby(BattleUnit u){for(int i=drops.Count-1;i>=0;i--)if(CollectPickup(u,drops[i].Id))break;for(int i=relicDrops.Count-1;i>=0;i--)if(CollectRelic(u,relicDrops[i].Id))break;}
        public bool Dash(SkillActor actor,Vector2 direction,float distance)=>Move(Find(actor),direction,distance);
        public bool Wall(SkillActor actor,Vector2 dir,float distance,float radius,float duration){
            var a=Find(actor);if(Finished||a==null||!actor.Alive||cover.Count>=20||!Finite(dir))return false;
            Vector2 p=a.Position+dir.normalized*distance;if(Blocked(p,radius))return false;
            cover.Add((p,radius,Time+duration));return true;
        }
        public bool Turret(SkillActor actor,Vector2 dir,float distance,float health,float duration,float damage){
            var a=Find(actor);if(Finished||a==null||!actor.Alive||!Finite(dir)||!Finite(new Vector2(distance,health))||!Finite(new Vector2(duration,damage))||distance<0||distance>30||health<=0||health>1000||duration<=0||duration>120||damage<=0||damage>300||units.Count(u=>u.Team==a.Team&&u.Temporary&&u.State.Alive)>=3)return false;
            Vector2 p=a.Position+dir.normalized*distance;if(Blocked(p,1.6f))return false;
            var t=Add(a.Team,BattleTargetKind.Structure,new SkillActor(health),p,a.Lane,temporary:true);t.Expires=Time+duration;t.AttackDamage=damage;return true;
        }
        // Free offline demonstration only; no persistent stone grants or debits.
        private bool practiceCounterUsed;
        private BattleUnit counterTarget;
        private float counterUntil;
        public BattleUnit ActivePracticeCounterTarget=>counterTarget!=null&&counterTarget.State.Alive&&counterTarget.State.Buff(ArenaStoneRules.CounterBuff,Time)>0?counterTarget:null;
        public float PracticeCounterRemaining=>ActivePracticeCounterTarget==null?0:Mathf.Max(0,counterUntil-Time);
        public bool PracticeCounterUsed=>practiceCounterUsed;
        public BattleUnit PracticeCounterTarget=>IsAuthoritative||Finished||AutonomousTraining||practiceCounterUsed||!Player.State.CanCast(Time)?null:units.Where(u=>u.Kind==BattleTargetKind.Hero&&u.Team!=Player.Team&&u.State.Alive&&IsVisibleTo(Player.Team,u)&&ClearSight(Player.Position,u.Position)&&Dist(Player,u)<=ArenaStoneRules.CounterRange).OrderBy(u=>Dist(Player,u)).ThenBy(u=>u.Id).FirstOrDefault();
        public bool TryPracticeCounter(string stoneHero,int enemyUnitId){
            var enemy=units.FirstOrDefault(u=>u.Id==enemyUnitId);
            if(IsAuthoritative||AutonomousTraining||enemy==null||enemy.Kind!=BattleTargetKind.Hero||!Player.State.CanCast(Time)||!IsVisibleTo(Player.Team,enemy)||!ClearSight(Player.Position,enemy.Position)||
               !ArenaStoneRules.CanCounter(stoneHero,enemy.State.Kit?.Id,enemy.Team!=Player.Team,
                  enemy.State.Alive,!Finished,false,practiceCounterUsed?1:0,Dist(Player,enemy),
                  enemy.State.Buff(ArenaStoneRules.CounterBuff,Time)>0))return false;
            enemy.State.Set(ArenaStoneRules.CounterBuff,1,Time+ArenaStoneRules.CounterDuration,Time);
            counterTarget=enemy;counterUntil=Time+ArenaStoneRules.CounterDuration;practiceCounterUsed=true;return true;
        }
        public bool CastPlayer(SkillSlot slot,Vector2 aim){
            bool ok=TryHeroCast(Player,slot,aim);if(ok)Player.RecallEnds=0;
            if(!IsAuthoritative&&!AutonomousTraining&&Enum.IsDefined(typeof(SkillSlot),slot)){
                var s=Player.State;
                if(ok)AttackFeedback("Cast: "+s.Kit.Skill(slot).Id.Replace('_',' '));
                else if(!s.CanCast(Time)||Finished)AttackFeedback("Skill unavailable");
                else if(slot==SkillSlot.Ultimate&&s.Level<6)AttackFeedback("Ultimate unlocks at level 6");
                else if(slot==SkillSlot.Secondary&&s.Level<3)AttackFeedback("Skill 2 unlocks at level 3");
                else if(s.Remaining(slot,Time)>0)AttackFeedback("Skill on cooldown");
                else if(s.Mana<SkillActor.ManaCost(slot))AttackFeedback("Not enough mana");
                else AttackFeedback("Skill needs a valid target or clear path");
            }
            return ok;
        }
        // Offline touch intent: one bounded approach/attack, never an infinite auto-chase.
        // The authoritative network action and direct simulation APIs retain their original contract.
        private int pendingAttackUnit,pendingAttackCamp;
        private float pendingAttackUntil,attackFeedbackUntil;
        private string attackFeedback="";
        public bool HasPendingPlayerAttack=>pendingAttackUnit!=0||pendingAttackCamp!=0;
        public string PlayerAttackFeedback=>Time<attackFeedbackUntil?attackFeedback:"";
        private void AttackFeedback(string message){attackFeedback=message;attackFeedbackUntil=Time+1.7f;}
        public void CancelPlayerAttack(){pendingAttackUnit=pendingAttackCamp=0;pendingAttackUntil=0;attackFeedback="";attackFeedbackUntil=0;}
        private bool ValidAttackUnit(BattleUnit u)=>u!=null&&u.Team!=Player.Team&&Attackable(u)&&u.State.Buff("invulnerable",Time)<=0&&IsVisibleTo(Player.Team,u)&&ClearSight(Player.Position,u.Position);
        private bool ValidAttackCamp(WildernessCamp c)=>c!=null&&c.Alive&&IsPositionVisibleTo(Player.Team,c.Position)&&ClearSight(Player.Position,c.Position);
        private static string AttackName(BattleUnit u)=>u.State.Kit!=null?u.State.Kit.Name:u.Core?"fortress core":u.IsVillageBuilding?"building":u.Kind==BattleTargetKind.Structure?"tower":u.Kind.ToString().ToLowerInvariant();
        public bool RequestPlayerBasic(Vector2 aim,BattleTargetKind? kind=null){
            if(IsAuthoritative||AutonomousTraining||Finished||!Finite(aim)||kind.HasValue&&kind!=BattleTargetKind.Minion&&kind!=BattleTargetKind.Structure)return false;
            CancelPlayerAttack();
            var p=Player;var a=p.State;
            if(!a.CanAttack(Time)||a.Buff("blind",Time)>0){AttackFeedback("Attack unavailable");return false;}
            float range=a.Kit.BasicRange,searchRange=range+8f;
            var candidates=Enemies(a,searchRange,aim).Select(Find).Where(u=>ValidAttackUnit(u)&&(!kind.HasValue||u.Kind==kind.Value));
            var target=candidates.OrderBy(u=>Dist(p,u)>range?1:0).FirstOrDefault();
            WildernessCamp camp=null;
            if(!kind.HasValue&&(target==null||Dist(p,target)>range)){
                camp=wilderness.Camps.Where(c=>ValidAttackCamp(c)&&Vector2.Distance(p.Position,c.Position)<=searchRange&&OfflineMatchRules.InAimCone(c.Position-p.Position,aim))
                    .OrderBy(c=>Vector2.Distance(p.Position,c.Position)).ThenBy(c=>c.Id).FirstOrDefault();
                if(camp!=null&&target!=null&&Vector2.Distance(p.Position,camp.Position)>range)camp=null;
            }
            if(camp!=null)target=null;
            if(target==null&&camp==null){
                bool protectedCore=kind==BattleTargetKind.Structure&&units.Any(u=>u.Team!=p.Team&&u.Core&&u.State.Alive&&!CoreOpen(u.Team)&&Dist(p,u)<=searchRange&&IsVisibleTo(p.Team,u)&&ClearSight(p.Position,u.Position));
                AttackFeedback(protectedCore?"Core protected: destroy a lane tower first":kind==BattleTargetKind.Structure?"No exposed enemy structure nearby":kind==BattleTargetKind.Minion?"No enemy minion nearby":"No enemy or creature nearby");return false;
            }
            pendingAttackUnit=target?.Id??0;pendingAttackCamp=camp?.Id??0;
            pendingAttackUntil=Time+3.5f;
            p.RecallEnds=0;
            return AdvancePlayerAttack(0);
        }
        private bool AdvancePlayerAttack(float speed){
            if(!HasPendingPlayerAttack)return false;
            var p=Player;var a=p.State;
            if(Finished||Time>=pendingAttackUntil||!a.CanAttack(Time)||a.Buff("blind",Time)>0){CancelPlayerAttack();AttackFeedback("Attack cancelled");return false;}
            var target=pendingAttackUnit==0?null:units.FirstOrDefault(u=>u.Id==pendingAttackUnit);
            var camp=pendingAttackCamp==0?null:wilderness.Find(pendingAttackCamp);
            if(pendingAttackUnit!=0&&!ValidAttackUnit(target)||pendingAttackCamp!=0&&!ValidAttackCamp(camp)){CancelPlayerAttack();AttackFeedback("Target lost or protected");return false;}
            Vector2 at=target!=null?target.Position:camp.Position;
            string name=target!=null?AttackName(target):camp.Kind.ToString();
            float distance=Vector2.Distance(p.Position,at),range=a.Kit.BasicRange;
            if(distance>range+8f){CancelPlayerAttack();AttackFeedback("Target too far");return false;}
            if(distance<=range){
                if(BasicAttackRemaining(p)>0){AttackFeedback("Attack queued: cooldown");return true;}
                bool hit=Basic(p,Vector2.zero,null,pendingAttackCamp,pendingAttackUnit);
                CancelPlayerAttack();AttackFeedback(hit?"Hit: "+name:"Attack blocked");return hit;
            }
            if(!a.CanMove(Time)){CancelPlayerAttack();AttackFeedback("Cannot approach target");return false;}
            if(speed>0)Steer(p,at-p.Position,speed);
            AttackFeedback("Approaching "+name);return true;
        }
        public bool PlayerAttack(Vector2 aim)=>Basic(Player,aim);
        public bool PlayerAttackTarget(BattleTargetKind kind,Vector2 aim)=>Basic(Player,aim,kind);
        public bool PlayerAttackUnit(int unitId)=>unitId>0&&Basic(Player,Vector2.zero,null,0,unitId);
        public bool RecallPlayer()=>BeginRecall(Player);
        private bool BeginRecall(BattleUnit u){if(Finished||!u.State.CanMove(Time)||!u.State.CanCast(Time)||!CanRespawn(u.Team)||u.IsRecalling||Vector2.Distance(u.Position,u.Spawn)<10)return false;u.RecallEnds=Time+4;return true;}
        private void ApplyCovenant(BattleUnit u,CovenantLoadout loadout,CovenantStats bonus){
            var old=u.CovenantBonus;u.Covenant=loadout;u.CovenantBonus=bonus;var a=u.State;
            a.MaxHealth+=bonus.Health-old.Health;a.Health=Mathf.Clamp(a.Health+bonus.Health-old.Health,1,a.MaxHealth);
            a.MaxMana+=bonus.Mana-old.Mana;a.Mana=Mathf.Clamp(a.Mana+bonus.Mana-old.Mana,0,a.MaxMana);
            a.TalentCooldown=bonus.Cooldown;a.TalentRecovery=bonus.Recovery;
        }
        public bool SelectPlayerCovenant(CovenantLoadout loadout){
            if(Finished||Time!=0||!Player.State.Alive||Player.State.CastSequence!=0||Player.Kills!=0||Player.Deaths!=0||!CovenantPaths.TryResolve(loadout,out var stats))return false;
            ApplyCovenant(Player,loadout,stats);
            foreach(var u in units.Where(x=>x!=Player&&x.Kind==BattleTargetKind.Hero&&!x.Covenant.HasValue)){var bot=CovenantPaths.DefaultFor(u.State.Kit.Id);if(CovenantPaths.TryResolve(bot,out var bonus))ApplyCovenant(u,bot,bonus);}
            return true;
        }
        public bool SelectPlayerTactic(ArenaTactic tactic){if(Finished||Time!=0||Player.TacticReadyAt>0||ArenaTacticalRules.Cooldown(tactic)<0)return false;Player.Tactic=tactic;return true;}
        public bool UsePlayerTactic(Vector2 aim)=>UseTactic(Player,aim);
        private bool UseTactic(BattleUnit u,Vector2 aim){
            var a=u.State;var tactic=u.Tactic;float cooldown=ArenaTacticalRules.Cooldown(tactic);
            if(Finished||!a.Alive||!Finite(aim)||cooldown<0||Time<u.TacticReadyAt||a.Buff("suppression",Time)>0||tactic!=ArenaTactic.CleansingLight&&!a.CanCast(Time))return false;
            bool ok=false;float before=a.Health;var enemies=Enemies(a,6,aim).Where(e=>e.Kit!=null).ToArray();
            switch(tactic){
                case ArenaTactic.Renew:a.Heal(35);ok=a.Health>before;break;
                case ArenaTactic.SwiftPassage:ok=Dash(a,aim,5);break;
                case ArenaTactic.DivineRefuge:ok=a.AddTemporaryShield(40,Time+5,Time)>0;break;
                case ArenaTactic.CleansingLight:a.Cleanse(Time);a.Set("ccimmune",1,Time+1.5f,Time);ok=true;break;
                case ArenaTactic.FinalStrike:var target=enemies.FirstOrDefault(e=>e.Health/e.MaxHealth<=.25f);ok=target!=null&&Hit(a,target,35);break;
                case ArenaTactic.SharedGrace:foreach(var ally in Allies(a,8)){float hp=ally.Health;ally.Heal(20);ok|=ally.Health>hp;}break;
                case ArenaTactic.Pursuit:a.Set("haste",.22f,Time+4,Time);ok=true;break;
                case ArenaTactic.BindingSeal:var foe=enemies.FirstOrDefault();if(foe!=null&&foe.Buff("ccimmune",Time)<=0){foe.Set("root",1,Time+1,Time);ok=true;}break;
                case ArenaTactic.GuardiansStand:a.Set("guard",.25f,Time+4,Time);ok=true;break;
                case ArenaTactic.BattleFervor:a.Set("attack_speed",.25f,Time+5,Time);ok=true;break;
                case ArenaTactic.Rally:foreach(var ally in Allies(a,8)){ally.Set("haste",.15f,Time+4,Time);ok=true;}break;
                case ArenaTactic.WildernessMastery:ok=HitCamp(u,FindCamp(u,aim,6),6,90);break;
            }
            if(ok){u.TacticReadyAt=Time+cooldown;u.RecallEnds=0;}return ok;
        }
        public bool CanShopPlayer=>!Finished&&Player.State.Alive&&CoreAlive(Player.Team)&&Vector2.Distance(Player.Position,Player.Spawn)<=12;
        public bool BuyPlayer(string item)=>Buy(Player,item);
        public bool SellPlayer(string item)=>Sell(Player,item);
        private void GearChanged(BattleUnit u,string item,bool purchased){
            u.State.EquipmentCooldown=(u.Gear.Contains("wisdom")?.12f:0)+u.RelicStats.Cooldown;
            if(item=="vitality"){u.State.MaxHealth+=purchased?45:-45;u.State.Health=Mathf.Min(u.State.MaxHealth,u.State.Health);}
        }
        private bool Buy(BattleUnit u,string item){int gold=u.Gold;bool ok=OfflineMatchRules.TryBuy(item,u.Gear,ref gold,Vector2.Distance(u.Position,u.Spawn),u.State.Alive,!Finished&&CoreAlive(u.Team));u.Gold=gold;if(ok){GearChanged(u,item,true);u.PurchaseFeedbackSequence++;PlayerReceipt(u,item,0,0,"bought");}return ok;}
        private bool Sell(BattleUnit u,string item){int gold=u.Gold;bool ok=OfflineMatchRules.TrySell(item,u.Gear,ref gold,Vector2.Distance(u.Position,u.Spawn),u.State.Alive,!Finished&&CoreAlive(u.Team));u.Gold=gold;if(ok){GearChanged(u,item,false);PlayerReceipt(u,item,0,0,"sold");}return ok;}
        public float BasicAttackCooldown(BattleUnit u){
            if(u==null||u.State.Kit==null)return 0;
            float speed=1+(u.Gear.Contains("fervor")?.2f:0)+u.CovenantBonus.AttackSpeed+Mathf.Clamp(u.State.Buff("attack_speed",Time),0,.25f);
            return u.State.Kit.BasicCooldown/Mathf.Max(.01f,speed);
        }
        public float BasicAttackRemaining(BattleUnit u)=>u==null?0:Mathf.Max(0,BasicAttackCooldown(u)-(Time-u.LastAttack));
        private bool Basic(BattleUnit u,Vector2 aim,BattleTargetKind? kind=null,int campId=0,int unitId=0){
            var a=u.State;var k=a.Kit;
            if(Finished||!a.CanAttack(Time)||k==null||!Finite(aim)||BasicAttackRemaining(u)>0)return false;
            if(campId!=0){var camp=wilderness.Find(campId);if(campId<0||!HitCamp(u,camp,k.BasicRange,k.BasicDamage+u.RelicStats.Attack+(u.Gear.Contains("blade")?7:0)))return false;u.LastAttackTargetPosition=camp.Position;u.LastAttack=Time;return true;}
            var target=Enemies(a,k.BasicRange,aim).FirstOrDefault(e=>(IsAuthoritative||e.Buff("invulnerable",Time)<=0)&&(!kind.HasValue||Find(e).Kind==kind.Value)&&(unitId==0||Find(e).Id==unitId));
            if(target==null){var camp=FindCamp(u,aim,k.BasicRange);if(unitId!=0||kind.HasValue||!HitCamp(u,camp,k.BasicRange,k.BasicDamage+u.RelicStats.Attack+(u.Gear.Contains("blade")?7:0)))return false;u.LastAttackTargetPosition=camp.Position;}
            else {var at=Find(target).Position;var facing=(at-u.Position).normalized;if(!ResolveHit(a,target,k.BasicDamage,true))return false;u.AttackFacing=facing;u.LastAttackTargetPosition=at;}
            u.LastAttack=Time;return true;
        }
        public static float ExperienceThreshold(int level)=>65f*level+18f*level*level;
        private static void GainXp(BattleUnit u,float n){
            var a=u.State;if(a.Kit==null||!a.Alive)return;u.Xp+=n;
            while(a.Level<15){float threshold=ExperienceThreshold(a.Level);if(u.Xp<threshold)break;u.Xp-=threshold;a.Level++;a.MaxHealth+=8;a.Heal(22);a.Mana=Mathf.Min(a.MaxMana,a.Mana+12);}
        }
        private int MinionCount(ArenaTeam team)=>units.Count(u=>u.Team==team&&u.Kind==BattleTargetKind.Minion&&u.State.Alive);
        private BattleUnit ProductionSite(ArenaTeam team)=>units.Where(u=>u.Team==team&&u.State.Alive&&(u.IsBarracks||u.Core)).OrderBy(u=>u.Core?0:1).ThenBy(u=>u.Id).FirstOrDefault();
        private bool TryPaidSpawnSites(ArenaTeam team,Vector2 origin,int count,out Vector2[] sites){
            sites=new Vector2[count];var forward=team==ArenaTeam.Lux?Vector2.right:Vector2.left;var side=new Vector2(-forward.y,forward.x);int n=0;
            for(int row=0;row<4&&n<count;row++)for(int col=0;col<5&&n<count;col++){
                int offset=col==0?0:(col%2==1?1:-1)*((col+1)/2);
                var candidate=origin+forward*(4+row*2.6f)+side*(offset*2.6f);
                if(Blocked(candidate)||navigation!=null&&!navigation.CanTraverse(candidate,candidate))continue;
                if(units.Any(x=>x.State.Alive&&Vector2.Distance(x.Position,candidate)<(x.Kind==BattleTargetKind.Structure?3f:1.8f)))continue;
                sites[n++]=candidate;
            }
            return n==count;
        }
        private bool Spawn(MinionSpawn m,Vector2? site=null,bool paid=false,WildernessKind? creature=null,bool reservedSite=false){
            if(Finished||Time>=OfflineMatchRules.MatchLimit||!ArenaDraftRules.ValidTeam(m.Team)||!Enum.IsDefined(typeof(ArenaLane),m.Lane)||MinionCount(m.Team)>=FactionMinionLimit||m.Power<=0||float.IsNaN(m.Power)||float.IsInfinity(m.Power))return false;
            var stats=MinionCombatRules.Stats(m.Role);
            var origin=site??new Vector2(m.Team==ArenaTeam.Lux?19:Width-19,LaneY[(int)m.Lane]);
            if(paid&&!IsAuthoritative&&!reservedSite){if(!TryPaidSpawnSites(m.Team,origin,1,out var sites))return false;origin=sites[0];}
            var u=Add(m.Team,BattleTargetKind.Minion,new SkillActor(stats.Health*m.Power),origin,m.Lane,role:m.Role);u.Power=m.Power;u.PaidMinion=paid;u.RecruitedCreature=creature;return true;
        }
        private int Towers(ArenaTeam team)=>units.Count(u=>u.Team==team&&u.Kind==BattleTargetKind.Structure&&!u.Core&&!u.Temporary&&!u.IsVillageBuilding&&u.State.Alive);
        // Trusted match-loop adapter. Slot identity is assigned by the server, never from a packet.
        internal bool ConfigureParticipant(int slot,ArenaTactic tactic,CovenantLoadout covenant){
            var u=Participant(slot);
            if(u==null||Finished||tick!=0||ArenaTacticalRules.Cooldown(tactic)<0||!CovenantPaths.TryResolve(covenant,out var stats))return false;
            u.Tactic=tactic;ApplyCovenant(u,covenant,stats);return true;
        }
        internal bool ApplyParticipantAction(int slot,MatchInput input){
            var u=Participant(slot);
            if(u==null||Finished)return false;
            // Team economy orders are restricted to the first trusted slot per faction.
            bool captain=slot==0||slot==5;
            switch(input.Action){
                case MatchAction.None:return true;
                case MatchAction.Attack:return Basic(u,input.Aim);
                case MatchAction.AttackUnit:return input.Target>0&&Basic(u,input.Aim,null,0,input.Target);
                case MatchAction.AttackCamp:
                    var camp=wilderness.Find(input.Target);
                    return camp!=null&&IsPositionVisibleTo(u.Team,camp.Position)&&Basic(u,input.Aim,null,input.Target);
                case MatchAction.Cast:
                    bool cast=u.State.TryCast(this,(SkillSlot)input.Target,input.Aim,Time,!Finished);
                    if(cast)u.RecallEnds=0;return cast;
                case MatchAction.Recall:return BeginRecall(u);
                case MatchAction.Tactic:return UseTactic(u,input.Aim);
                case MatchAction.Buy:return Buy(u,input.Text);
                case MatchAction.Sell:return Sell(u,input.Text);
                case MatchAction.CollectPickup:return CollectPickup(u,input.Target);
                case MatchAction.CollectRelic:return CollectRelic(u,input.Target);
                case MatchAction.WorkerOrder:return captain&&OrderWorker(u.Team,input.Text,(VillageWorkerOrder)input.Target);
                case MatchAction.WorkerResource:return captain&&OrderResource(u.Team,input.Text,input.Target==-1?(VillageResourceKind?)null:(VillageResourceKind)input.Target);
                case MatchAction.Build:return captain&&BuildNearBase(u.Team,(VillageBuildOrder)input.Target);
                case MatchAction.Repair:return captain&&QueueConstruction(u.Team,VillageBuildOrder.Repair,Vector2.zero,input.Target);
                case MatchAction.CancelBuild:
                    if(!captain)return false;var builder=Builder(u.Team);
                    if(builder?.Construction==null)return false;builder.Construction=null;return true;
                case MatchAction.TradeBuy:return captain&&Trade(u.Team,(VillageResourceKind)input.Target,true);
                case MatchAction.TradeSell:return captain&&Trade(u.Team,(VillageResourceKind)input.Target,false);
                case MatchAction.Recruit:return captain&&QueueRecruitment(u.Team);
                case MatchAction.CancelRecruit:
                    if(!captain||!RecruitmentPending(u.Team))return false;
                    recruitmentEnd[(int)u.Team]=0;recruitmentSite[(int)u.Team]=0;return true;
                default:return false;
            }
        }
        internal void AdvanceAuthoritative(Vector2[] moves){
            if(!IsAuthoritative||Finished||moves==null||moves.Length!=participants.Length)return;
            Tick(Vector2.zero,moves);
        }
        public void Advance(float seconds,Vector2 playerMove){
            if(IsAuthoritative||Finished||float.IsNaN(seconds)||float.IsInfinity(seconds)||seconds<0)return;
            accumulator+=Math.Min(seconds,.5f);
            while(accumulator+1e-7>=Step&&!Finished){accumulator-=Step;Tick(Vector2.ClampMagnitude(Finite(playerMove)?playerMove:Vector2.zero,1));}
        }
        private void Tick(Vector2 move,Vector2[] participantMoves=null){
            tick++;cover.RemoveAll(c=>c.expires<=Time);fallen.RemoveAll(f=>Time-f.Time>25);
            drops.RemoveAll(d=>Time-d.SpawnedAt>=ArenaPickupCatalog.Lifetime);relicDrops.RemoveAll(d=>Time-d.SpawnedAt>=ArenaRelicCatalog.Lifetime);
            foreach(var m in waves.Advance(Step,Towers(ArenaTeam.Lux),Towers(ArenaTeam.Tenebra)))Spawn(m);
            foreach(var u in units)u.State.Clock=Time;
            AdvanceWilderness();if(Finished)return;
            AdvanceJungleHazards();if(Finished)return;
            AdvanceResourceNodes();AdvanceWorkers();AdvanceConstruction();AdvanceRecruitment();
            foreach(var village in villages){if(Finished)break;advancingVillage=village.Team;try{village.Advance(Step);}finally{advancingVillage=null;}}
            foreach(var u in units)if(u.Villager!=null){
                if(!u.State.Alive&&u.Villager.Alive){u.Position=u.Spawn;u.ClearCargo();u.WorkerOrder=VillageWorkerOrder.Gather;u.VillageThreatId=0;u.VillageThreatUntil=0;u.LastAttack=float.NegativeInfinity;}
                u.State.Health=u.Villager.Health;
            }
            if(tick%10==0)VillageAuras();
            HeroPassives();
            ObserveHumanForLearning();
            var copy=units.ToArray();
            foreach(var u in copy){
                if(Finished)break;var a=u.State;if(u.Villager!=null){if(!IsAuthoritative)DefendVillageWorker(u);continue;}
                if(u.Temporary&&u.Expires<=Time)a.Health=0;
                if(!a.Alive){
                    if(u==Player&&!IsAuthoritative)CancelPlayerAttack();
                    if(u.Kind==BattleTargetKind.Hero&&CanRespawn(u.Team)&&Time>=u.RespawnAt){a.Respawn();u.Position=u.Spawn;u.Retreat=false;}
                    continue;
                }
                if(u.Kind==BattleTargetKind.Hero){
                    bool human=HumanControlled(u);
                    Vector2 heroMove=IsAuthoritative?participantMoves[Array.IndexOf(participants,u)]:move;
                    if(u.IsRecalling){
                        if(!CanRespawn(u.Team)||!a.CanMove(Time)||!a.CanCast(Time)||human&&heroMove.sqrMagnitude>=.0025f)u.RecallEnds=0;
                        else if(Time>=u.RecallEnds){u.Position=u.Spawn;u.RecallEnds=0;u.Retreat=false;}
                        else continue;
                    }
                    a.Heal(a.Buff("regen",Time)*Step);
                    a.Mana=Mathf.Min(a.MaxMana,a.Mana+((u.Gear.Contains("wisdom")?1.4f:0)+u.RelicStats.Regen)*Step);
                    if(tick%10==0&&Time<OfflineMatchRules.MatchLimit){u.Gold=Mathf.Min(9999,u.Gold+2);GainXp(u,3);}
                    if(CanRespawn(u.Team)&&Vector2.Distance(u.Position,u.Spawn)<10){a.Heal(.8f);a.Mana=Mathf.Min(a.MaxMana,a.Mana+.8f);}
                    float speed=OfflineMatchRules.MoveSpeed(a.Kit.Speed,u.Gear.Contains("boots"))*(1+u.RelicStats.Speed+u.CovenantBonus.Speed)*(1+a.Buff("haste",Time))*(1-Mathf.Clamp(a.Buff("slow",Time),0,.45f));
                    if(a.Kit.Id=="jawo"&&Time-u.RhythmAt<=4)speed*=1+.02f*u.RhythmStacks;
                    if(units.Any(v=>v.Team==u.Team&&v.State.Alive&&v.State.Kit?.Id=="ellusur"&&Dist(u,v)<=8.75f))speed*=1.1f;
                    if(human){if(!IsAuthoritative&&heroMove.sqrMagnitude>=.0025f&&HasPendingPlayerAttack)CancelPlayerAttack();if(!IsAuthoritative&&HasPendingPlayerAttack)AdvancePlayerAttack(speed);else Move(u,heroMove,speed*heroMove.magnitude*Step);if(IsAuthoritative)CollectNearby(u);continue;}
                    Bot(u,speed);if(!Finished)CollectNearby(u);
                }else if(u.Kind==BattleTargetKind.Minion)Minion(u);
                else Structure(u);
            }
            for(int i=units.Count-1;i>=0;i--){var u=units[i];if(!u.State.Alive&&(u.Kind==BattleTargetKind.Minion||u.Temporary||u.Villager?.Recruited==true)){if(u.Villager?.Recruited==true)villages[(int)u.Team].RemoveLostWorker(u.Villager);byState.Remove(u.State);units.RemoveAt(i);}}
            CheckElimination();
            // 15 minutes is reinforcement cutoff, not an arbitrary winner. If neither faction can move/attack, draw rather than award a false victory.
            if(!Finished&&Time>=OfflineMatchRules.MatchLimit){
                bool mobile=units.Any(u=>u.State.Alive&&(u.Temporary||u.Kind==BattleTargetKind.Hero||u.Kind==BattleTargetKind.Minion&&u.Role!=MinionRole.Healer));
                bool activeDefense=units.Any(u=>u.IsCombatStructure&&u.State.Alive&&units.Any(v=>v.Team!=u.Team&&Attackable(v)&&Dist(u,v)<=10&&ClearSight(u.Position,v.Position)));
                if(!mobile&&!activeDefense)Finish(null,"no-combatants");
                else if(Time-Mathf.Max(lastFactionDamage,OfflineMatchRules.MatchLimit)>=180)Finish(null,"overtime-inactivity");
                else if(Time>=1800)Finish(null,"overtime-safety-limit");
            }
        }
        // Classic conquest: surviving towers before core health ratio; an exact tie stays a draw.
        public static ArenaTeam? ResolveTimeout(int luxTowers,int tenebraTowers,float luxCoreRatio,float tenebraCoreRatio){
            if(luxTowers!=tenebraTowers)return luxTowers>tenebraTowers?ArenaTeam.Lux:ArenaTeam.Tenebra;
            string w=OfflineMatchRules.TimeLimitWinner(luxCoreRatio,tenebraCoreRatio);
            return w=="A"?ArenaTeam.Lux:w=="B"?ArenaTeam.Tenebra:(ArenaTeam?)null;
        }
        // The fixed map's structures are known objectives, not hidden moving targets.
        // Rotate into the fortress after clearing the assigned lane rather than stall at its edge.
        private Vector2 LaneGoal(BattleUnit u){
            float y=LaneY[(int)u.Lane];
            if(Mathf.Abs(u.Position.y-y)>4&&Mathf.Abs(u.Position.x-u.Spawn.x)<24)return new Vector2(u.Position.x,y);
            var enemy=(ArenaTeam)(1-(int)u.Team);
            if(!IsAuthoritative){
                var tower=ActiveTowers(enemy).FirstOrDefault(v=>v.Lane==u.Lane);
                if(tower!=null)return sculptedRift?SculptedRiftLayout.LaneWaypoint((int)u.Lane,u.Position,u.Team==ArenaTeam.Lux,tower.Position):tower.Position;
                var core=units.FirstOrDefault(v=>v.Team==enemy&&v.Core&&Attackable(v));
                if(core!=null)return core.Position;
            }
            return new Vector2(u.Team==ArenaTeam.Lux?Width-14:14,y);
        }
        // Respond to actual visible incursions near the village. Keep at most two
        // healthy allied bots assigned per threat; never take control of the player.
        private BattleUnit DefenseThreat(BattleUnit u){
            if(IsAuthoritative||HumanControlled(u)||u.Retreat||(int)Difficulty<(int)ArenaDifficulty.Normal||!CoreAlive(u.Team)||u.State.Health/u.State.MaxHealth<.55f)return null;
            var home=Base(u.Team);
            if(Vector2.Distance(u.Position,home)>55f)return null;
            var threat=units.Where(v=>v.Team!=u.Team&&v.Kind==BattleTargetKind.Hero&&Attackable(v)&&
                Vector2.Distance(v.Position,home)<=24f&&IsVisibleTo(u.Team,v))
                .OrderBy(v=>Vector2.Distance(v.Position,home)).ThenBy(v=>v.Id).FirstOrDefault();
            if(threat==null)return null;
            float distance=Dist(u,threat);
            int closer=units.Count(v=>v!=u&&v.Team==u.Team&&v.Kind==BattleTargetKind.Hero&&v.State.Alive&&
                !HumanControlled(v)&&!v.Retreat&&v.State.Health/v.State.MaxHealth>=.55f&&
                Vector2.Distance(v.Position,home)<=55f&&
                (Dist(v,threat)<distance||(Dist(v,threat)==distance&&v.Id<u.Id)));
            return closer<2?threat:null;
        }
        public static float HazardClearance(Vector2 point,Vector2 center,float radius)=>Vector2.Distance(point,center)-radius;
        public static float HazardSegmentClearance(Vector2 from,Vector2 to,Vector2 center,float radius){
            var delta=to-from;float length=delta.sqrMagnitude;
            float fraction=length>.0001f?Mathf.Clamp01(Vector2.Dot(center-from,delta)/length):0;
            return HazardClearance(from+delta*fraction,center,radius);
        }
        float JungleClearance(Vector2 point){
            float clearance=float.PositiveInfinity;
            foreach(var h in hazards){
                clearance=Mathf.Min(clearance,HazardClearance(point,h.Position,h.WarningRadius+2));
                clearance=Mathf.Min(clearance,HazardClearance(point,h.Home,h.Demon?22:12));
            }
            return clearance;
        }
        bool SafeJungleSegment(Vector2 from,Vector2 to){
            foreach(var h in hazards)if(HazardSegmentClearance(from,to,h.Position,h.WarningRadius+2)<0||HazardSegmentClearance(from,to,h.Home,h.Demon?22:12)<0)return false;
            return true;
        }
        static readonly float[] AvoidAngles={0,30,-30,60,-60,90,-90,120,-120,150,-150,180};
        bool HazardSteer(BattleUnit u,Vector2 dir,float speed){
            if(!JungleHazardsActive||u.Kind!=BattleTargetKind.Hero||HumanControlled(u)||dir.sqrMagnitude<.001f)return false;
            float current=JungleClearance(u.Position);
            float look=Mathf.Min(8,Mathf.Max(1,dir.magnitude));
            var forward=dir.normalized;
            if(current>=0&&SafeJungleSegment(u.Position,u.Position+forward*look))return false;
            float step=Mathf.Min(speed*Step,dir.magnitude);
            if(step<=0)return true;
            Vector2 chosen=Vector2.zero;float best=float.NegativeInfinity;
            foreach(float angle in AvoidAngles){
                float rad=angle*Mathf.Deg2Rad,cos=Mathf.Cos(rad),sin=Mathf.Sin(rad);
                var heading=new Vector2(forward.x*cos-forward.y*sin,forward.x*sin+forward.y*cos);
                var next=u.Position+heading*step;
                if(Blocked(next)||(navigation!=null&&!navigation.CanTraverse(u.Position,next)))continue;
                float clearance=JungleClearance(next);
                if(current<0?clearance<=current+.0001f:!SafeJungleSegment(u.Position,next))continue;
                float ahead=JungleClearance(u.Position+heading*look);
                float score=current<0?clearance*4+ahead*.15f+Vector2.Dot(heading,forward)*.05f:Vector2.Dot(heading,forward)*2+Mathf.Clamp(ahead,-8,8)*.18f;
                if(score>best){best=score;chosen=heading;}
            }
            if(chosen.sqrMagnitude>0)Move(u,chosen,step);
            // If every step is unsafe, hold rather than walk into the hazard.
            return true;
        }
        private void Steer(BattleUnit u,Vector2 dir,float speed){
            if(HazardSteer(u,dir,speed))return;
            if(dir.sqrMagnitude<1)return;float n=Mathf.Min(speed*Step,dir.magnitude);
            if(Move(u,dir,n))return;
            bool avoid=JungleHazardsActive&&u.Kind==BattleTargetKind.Hero&&!HumanControlled(u);
            bool Safe(Vector2 direction,float distance)=>!avoid||SafeJungleSegment(u.Position,u.Position+direction.normalized*distance);
            if(navigation!=null&&navigation.TryWaypoint(u.Position,u.Position+dir,out var waypoint)){
                var delta=waypoint-u.Position;float length=Mathf.Min(n,delta.magnitude);
                if(Safe(delta,length)&&Move(u,delta,length))return;
            }
            var left=new Vector2(-dir.y,dir.x);var right=-left;
            if(Safe(left,n)&&Move(u,left,n))return;
            if(Safe(right,n))Move(u,right,n);
        }
        private bool TrySupport(BattleUnit u){
            var a=u.State;var allies=units.Where(v=>v.Team==u.Team&&v.Kind==BattleTargetKind.Hero&&v.State.Alive&&Dist(u,v)<=9).ToArray();
            bool hurt=allies.Any(v=>v.State.Health<v.State.MaxHealth*.65f);
            bool danger=units.Any(v=>v.Team!=u.Team&&v.Kind==BattleTargetKind.Hero&&Attackable(v)&&IsVisibleTo(u.Team,v)&&Dist(u,v)<10);
            if(!hurt&&!danger)return false;
            switch(a.Kit.Id){
                case "van":if(hurt&&TryHeroCast(u,SkillSlot.Primary,Vector2.zero))return true;break;
                case "ace":if(hurt&&TryHeroCast(u,SkillSlot.Primary,Vector2.zero))return true;break;
                case "lhen":if(hurt&&TryHeroCast(u,SkillSlot.Secondary,Vector2.zero))return true;break;
                case "ellusur":if(hurt&&TryHeroCast(u,SkillSlot.Secondary,Vector2.zero))return true;break;
                case "angel":if(!IsAuthoritative&&hurt&&TryHeroCast(u,SkillSlot.Primary,Vector2.zero))return true;break;
            }
            if((int)Difficulty>=(int)ArenaDifficulty.Advanced&&danger&&allies.Count(v=>v.State.Health<v.State.MaxHealth*.8f)>=2){
                switch(a.Kit.Id){case "van":case "ace":case "lhen":case "ellusur":case "christian":case "phan":case "angel":return TryHeroCast(u,SkillSlot.Ultimate,Vector2.zero);}
            }return false;
        }
        // Match-local observed behavior only; no account data, hidden enemy positions or external AI.
        sealed class BotMemory {
            public int TargetId,ObservedCast,ObservedHero;
            public float SeenAt,NextThink,Pressure,LastDamage;
            public Vector2 LastSeen;
            public bool HasObservation;
            public int LastDeath, EnemyCastBursts;
            public float NextPurchase, RegroupUntil, FlankUntil, FeintUntil, NextFeint;
            public int FlankSide,FlankTarget;
        }
        readonly Dictionary<int,BotMemory> botMemory=new Dictionary<int,BotMemory>();
        OfflineBotLearning learned=new OfflineBotLearning();
        int learningObservations,learningCasts,learningAdvances,learningIsolated,lastObservedCast;
        Vector2 lastObservedPlayerPosition;
        int lastObserverId;
        bool previouslyObserved,learningCollected;
        public bool ConfigureBotLearning(OfflineBotLearning profile){
            if(IsAuthoritative||AutonomousTraining||Time!=0||profile==null)return false;
            learned=profile.Copy();return true;
        }
        // Only the enemy team's visible, local observations of the human player enter the profile.
        void ObserveHumanForLearning(){
            if(IsAuthoritative||AutonomousTraining||tick%10!=0||!Player.State.Alive){if(!Player.State.Alive)previouslyObserved=false;return;}
            var observer=units.Where(v=>v.Team!=Player.Team&&v.Kind==BattleTargetKind.Hero&&v.State.Alive&&Dist(v,Player)<=18&&ClearSight(v.Position,Player.Position)&&IsVisibleTo(v.Team,Player)).OrderBy(v=>Dist(v,Player)).ThenBy(v=>v.Id).FirstOrDefault();
            if(observer==null){previouslyObserved=false;return;}
            float distance=Dist(observer,Player);
            if(previouslyObserved&&lastObserverId==observer.Id){
                learningObservations++;
                if(Player.State.CastSequence>lastObservedCast)learningCasts++;
                if(Vector2.Distance(lastObservedPlayerPosition,observer.Position)-distance>1)learningAdvances++;
                if(!units.Any(v=>v!=Player&&v.Team==Player.Team&&v.Kind==BattleTargetKind.Hero&&v.State.Alive&&Dist(v,Player)<10&&IsVisibleTo(observer.Team,v)))learningIsolated++;
            }
            previouslyObserved=true;lastObservedCast=Player.State.CastSequence;lastObservedPlayerPosition=Player.Position;lastObserverId=observer.Id;
        }
        public bool TryCollectBotLearning(out OfflineBotLearning profile){
            profile=null;
            if(IsAuthoritative||AutonomousTraining||!Finished||learningCollected)return false;
            learningCollected=true;
            if(!learned.Learn(learningObservations,learningCasts,learningAdvances,learningIsolated))return false;
            profile=learned.Copy();return true;
        }
        public static float BotReactionSeconds(ArenaDifficulty difficulty,int personality){
            float baseline=difficulty==ArenaDifficulty.Beginner?.85f:difficulty==ArenaDifficulty.Normal?.60f:difficulty==ArenaDifficulty.Advanced?.42f:difficulty==ArenaDifficulty.Expert?.30f:.22f;
            return baseline+(Mathf.Abs(personality%5)*.035f);
        }
        public static float BotRiskThreshold(int personality,float pressure){
            return Mathf.Clamp(.30f+Mathf.Abs(personality%5)*.035f+Mathf.Clamp01(pressure)*.18f,.30f,.68f);
        }
        public enum BotStyle { Aggressive, Guardian, Hunter, Support, Strategist }
        public static BotStyle Personality(int slot)=>(BotStyle)((slot%5+5)%5);
        public static float BotEngagementScore(BotStyle style,float hp,int allies,int enemies,float pressure){
            float bias=style==BotStyle.Aggressive?.25f:style==BotStyle.Guardian?-.15f:style==BotStyle.Hunter?.10f:style==BotStyle.Support?-.10f:0;
            return Mathf.Clamp01(hp*.65f+.20f+Mathf.Clamp(allies-enemies,-3,3)*.13f-Mathf.Clamp01(pressure)*.35f+bias);
        }
        BotStyle Style(BattleUnit u){
            string id=u.State.Kit.Id;
            // Preserve existing authoritative AI policy for compatibility.
            if(IsAuthoritative){
                if(id=="van"||id=="ace"||id=="lhen"||id=="ellusur")return BotStyle.Support;
                if(u.Jungler)return BotStyle.Hunter;
                return Personality(u.Id);
            }
            switch(u.State.Kit.RoleProfile.Temperament){
                case HeroTemperament.Aggressive:return BotStyle.Aggressive;
                case HeroTemperament.Guardian:return BotStyle.Guardian;
                case HeroTemperament.Hunter:return BotStyle.Hunter;
                case HeroTemperament.Support:return BotStyle.Support;
                default:return BotStyle.Strategist;
            }
        }
        BotMemory Memory(BattleUnit u){
            if(!botMemory.TryGetValue(u.Id,out var m)){m=new BotMemory{LastDamage=u.DamageTaken};botMemory.Add(u.Id,m);}
            return m;
        }
        bool ObserveBot(BattleUnit u,BotMemory m){
            if(Time<m.NextThink)return false;
            m.NextThink=Time+BotReactionSeconds(Difficulty,u.Id);
            if(m.LastDeath!=u.Deaths){m.LastDeath=u.Deaths;m.FlankUntil=0;m.FeintUntil=0;m.RegroupUntil=0;m.TargetId=0;m.HasObservation=false;m.ObservedHero=0;m.Pressure=.25f;m.EnemyCastBursts=0;m.LastDamage=u.DamageTaken;}
            float delta=Mathf.Max(0,u.DamageTaken-m.LastDamage);m.LastDamage=u.DamageTaken;
            m.Pressure=Mathf.Clamp01(m.Pressure*.82f+delta/Mathf.Max(1,u.State.MaxHealth));
            var seen=units.Where(v=>v.Team!=u.Team&&v.Kind==BattleTargetKind.Hero&&v.State.Alive&&Dist(u,v)<=18&&IsVisibleTo(u.Team,v)&&ClearSight(u.Position,v.Position)).OrderBy(v=>Dist(u,v)).ThenBy(v=>v.Id).FirstOrDefault();
            if(seen!=null){
                if(m.HasObservation&&m.ObservedHero==seen.Id&&seen.State.CastSequence>m.ObservedCast){m.Pressure=Mathf.Clamp01(m.Pressure+.08f);m.EnemyCastBursts=Mathf.Min(5,m.EnemyCastBursts+1);}
                else m.EnemyCastBursts=Mathf.Max(0,m.EnemyCastBursts-1);
                m.ObservedHero=seen.Id;m.ObservedCast=seen.State.CastSequence;m.SeenAt=Time;m.LastSeen=seen.Position;m.HasObservation=true;
            }else if(Time-m.SeenAt>5){m.HasObservation=false;m.ObservedHero=0;m.TargetId=0;m.EnemyCastBursts=0;}
            return true;
        }
        // Skill policy reflects actual HeroSkillRules, never changes mana, cooldown or damage.
        public static SkillSlot? BotPreferredSkill(string hero,float distance,int enemies,int wounded,float hp,float targetHp,bool pressured,bool safeDash){
            bool close=distance<=6, group=enemies>=2, rescue=wounded>=2||hp<.35f;
            switch(hero){
                case "phan":if(rescue&&enemies>0)return SkillSlot.Ultimate;if(close)return SkillSlot.Primary;break;
                case "quin":if(distance<=12&&targetHp<.75f)return SkillSlot.Secondary;if(safeDash&&distance>13)return SkillSlot.Primary;break;
                case "van":if(rescue&&enemies>0)return SkillSlot.Ultimate;if(wounded>0)return SkillSlot.Primary;break;
                case "christian":if(rescue&&enemies>0)return SkillSlot.Ultimate;if(safeDash&&distance>3&&distance<=8)return SkillSlot.Primary;if(group)return SkillSlot.Secondary;break;
                case "lhen":if(wounded>=2)return SkillSlot.Ultimate;if(wounded>0)return SkillSlot.Secondary;if(close)return SkillSlot.Primary;break;
                case "ace":if(rescue&&enemies>0)return SkillSlot.Ultimate;if(wounded>0)return SkillSlot.Primary;break;
                case "ellusur":if(rescue&&enemies>0)return SkillSlot.Ultimate;if(wounded>0)return SkillSlot.Secondary;break;
                case "jawo":if(group&&distance<=9.5f)return SkillSlot.Ultimate;if(distance<=7.5f)return SkillSlot.Primary;if(safeDash&&distance<=9)return SkillSlot.Secondary;break;
                case "mitch":if(rescue&&enemies>0)return SkillSlot.Ultimate;if(distance<=13)return SkillSlot.Primary;break;
                case "niel":if(group&&distance<=14)return SkillSlot.Ultimate;if(safeDash&&distance>3&&distance<=8&&hp>.65f)return SkillSlot.Secondary;if(distance<=12)return SkillSlot.Primary;break;
                case "angel":if(rescue&&enemies>0)return SkillSlot.Ultimate;if(pressured||wounded>0)return SkillSlot.Primary;if(group)return SkillSlot.Secondary;break;
                case "vhen":if(group&&distance<=9)return SkillSlot.Ultimate;if(distance<=6)return SkillSlot.Secondary;if(distance<=10)return SkillSlot.Primary;break;
                case "trudice":if(group&&distance<=11)return SkillSlot.Ultimate;if(pressured&&distance<=6)return SkillSlot.Secondary;if(distance<=11)return SkillSlot.Primary;break;
            }
            return null;
        }
        bool BotDashSafe(BattleUnit u,Vector2 aim){
            if(aim.sqrMagnitude<.001f)return false;
            var end=u.Position+aim.normalized*7f;
            if(Blocked(end)||!ClearSight(u.Position,end)||(navigation!=null&&!navigation.CanTraverse(u.Position,end)))return false;
            if(JungleHazardsActive&&!SafeJungleSegment(u.Position,end))return false;
            return !units.Any(v=>v.Team!=u.Team&&v.IsCombatStructure&&v.State.Alive&&Vector2.Distance(v.Position,end)<10);
        }
        float BotFocusBonus(BattleUnit u,BattleUnit target){
            if(target.Kind!=BattleTargetKind.Hero)return 0;
            int allies=0;
            foreach(var v in units)if(v!=u&&v.Team==u.Team&&v.Kind==BattleTargetKind.Hero&&v.State.Alive&&Dist(u,v)<=18&&botMemory.TryGetValue(v.Id,out var m)&&m.TargetId==target.Id)allies++;
            return Mathf.Min(4,allies*1.5f);
        }
        private void Bot(BattleUnit u,float speed){
            if(JungleHazardsActive&&JungleClearance(u.Position)<0){
                var nearest=hazards.OrderBy(h=>Mathf.Min(HazardClearance(u.Position,h.Position,h.WarningRadius+2),HazardClearance(u.Position,h.Home,h.Demon?22:12))).First();
                var center=HazardClearance(u.Position,nearest.Position,nearest.WarningRadius+2)<HazardClearance(u.Position,nearest.Home,nearest.Demon?22:12)?nearest.Position:nearest.Home;
                var away=u.Position-center;HazardSteer(u,away.sqrMagnitude>.01f?away:Vector2.right,speed);return;
            }
            var a=u.State;var memory=Memory(u);bool thinking=ObserveBot(u,memory);
            float hp=a.Health/Mathf.Max(1,a.MaxHealth);var style=Style(u);
            u.Retreat=CanRespawn(u.Team)&&(OfflineMatchRules.Retreat(hp,u.Retreat)||hp<Mathf.Min(.68f,BotRiskThreshold(u.Id,memory.Pressure)+(u.Team!=Player.Team&&!AutonomousTraining?learned.RiskBias:0)));
            if(thinking&&Time>=memory.NextPurchase&&Vector2.Distance(u.Position,u.Spawn)<12&&CoreAlive(u.Team)){
                memory.NextPurchase=Time+1.5f;
                var order=hp<.45f||style==BotStyle.Guardian?new[]{"armor","vitality","boots","blade","aegis","wisdom"}:
                    style==BotStyle.Support?new[]{"wisdom","boots","armor","renewal","aegis","blade"}:
                    style==BotStyle.Hunter?new[]{"boots","blade","sealbreaker","armor","withering_thorn","renewal"}:
                    new[]{"blade","boots","armor","withering_thorn","sealbreaker","renewal"};
                foreach(var item in order)if(Buy(u,item))break;
            }
            if(u.Retreat){if(a.Health/a.MaxHealth<.45f)UseTactic(u,Vector2.zero);if(!units.Any(v=>v.Team!=u.Team&&Attackable(v)&&Dist(u,v)<15&&IsVisibleTo(u.Team,v))&&BeginRecall(u))return;Steer(u,u.Spawn-u.Position,speed);return;}
            bool supported=thinking&&TrySupport(u);
            var t=units.Where(v=>v.Team!=u.Team&&Attackable(v)&&Dist(u,v)<=18&&IsVisibleTo(u.Team,v)).OrderByDescending(v=>18-Dist(u,v)+(1-v.State.Health/v.State.MaxHealth)*7+(v.Core?9:v.Kind==BattleTargetKind.Hero?3.5f:v.Kind==BattleTargetKind.Structure?2:0)+((int)Difficulty>=(int)ArenaDifficulty.Advanced&&v.Kind==BattleTargetKind.Villager&&v.Villager?.Job.Effect==VillageEffect.Gather?4:0)+(ClearSight(u.Position,v.Position)?3:0)+(v.Id==memory.TargetId?2.5f:0)+(style==BotStyle.Hunter&&v.Kind==BattleTargetKind.Hero?(1-v.State.Health/v.State.MaxHealth)*5:0)+(style==BotStyle.Strategist&&v.IsCombatStructure?3:0)+BotFocusBonus(u,v)).ThenBy(v=>v.Id).FirstOrDefault();
            var defense=DefenseThreat(u);if(defense!=null)t=defense;
            if(thinking)memory.TargetId=t?.Id??0;
            // Local, visible numerical advantage: regroup rather than feed isolated deaths.
            if(HumanOffline&&u.Team==Player.Team&&u!=Player&&!u.Jungler&&t==null&&Time<PingUntil&&(u.Position-PingPosition).sqrMagnitude>36){
                Steer(u,PingPosition-u.Position,speed);return;
            }
            if(t!=null&&t.Kind==BattleTargetKind.Hero&&defense==null&&CanRespawn(u.Team)){
                var allies=units.Where(v=>v!=u&&v.Team==u.Team&&v.Kind==BattleTargetKind.Hero&&v.State.Alive&&Dist(u,v)<=18&&!v.Retreat).ToArray();
                int foes=units.Count(v=>v.Team!=u.Team&&v.Kind==BattleTargetKind.Hero&&v.State.Alive&&Dist(u,v)<=18&&IsVisibleTo(u.Team,v));
                float engage=BotEngagementScore(style,hp,allies.Length+1,foes,memory.Pressure);
                if(thinking&&engage<.40f)memory.RegroupUntil=Time+1.5f;
                if(Time<memory.RegroupUntil){
                    var ally=allies.OrderByDescending(v=>Dist(v,t)).ThenBy(v=>v.Id).FirstOrDefault();
                    var away=ally!=null&&Dist(ally,t)>Dist(u,t)+2?ally.Position-u.Position:u.Position-t.Position;
                    Steer(u,away,speed);return;
                }
            }
            if(t==null&&u.Jungler&&CanRespawn(u.Team)&&CoreAlive((ArenaTeam)(1-(int)u.Team))&&a.Health/a.MaxHealth>.55f){
                var camp=wilderness.Camps.Where(c=>c.Alive&&(!JungleHazardsActive||JungleClearance(c.Position)>=0)&&(c.Boss?Vector2.Distance(u.Position,c.Position)<40:((u.Team==ArenaTeam.Lux)==(c.Position.x<Width/2)))&&(Time<180||Vector2.Distance(u.Position,c.Position)<35)).OrderBy(c=>Vector2.Distance(u.Position,c.Position)).ThenBy(c=>c.Id).FirstOrDefault();
                if(camp!=null){var campDirection=camp.Position-u.Position;if(campDirection.magnitude>a.Kit.BasicRange*.9f||!ClearSight(u.Position,camp.Position))Steer(u,campDirection,speed);else if(thinking){if(camp.Health<=90)UseTactic(u,campDirection);Basic(u,campDirection,null,camp.Id);}return;}
            }
            if(t==null&&(!CoreAlive((ArenaTeam)(1-(int)u.Team))||Time>=OfflineMatchRules.MatchLimit))t=units.Where(v=>v.Team!=u.Team&&Attackable(v)&&IsVisibleTo(u.Team,v)).OrderBy(v=>Dist(u,v)).ThenBy(v=>v.Id).FirstOrDefault();
            var goal=t==null?LaneGoal(u):t.Position;
            if(t==null&&memory.HasObservation&&Time-memory.SeenAt<=3&&hp>.65f&&memory.Pressure<.45f&&style!=BotStyle.Support&&Vector2.Distance(u.Position,memory.LastSeen)>3&&Vector2.Distance(u.Position,memory.LastSeen)<22)goal=memory.LastSeen;
            if(t==null&&style==BotStyle.Support){
                var ally=units.Where(v=>v!=u&&v.Team==u.Team&&v.Kind==BattleTargetKind.Hero&&v.State.Alive&&!v.Retreat&&Dist(u,v)<24).OrderBy(v=>v.State.Health/v.State.MaxHealth).ThenBy(v=>v.Id).FirstOrDefault();
                if(ally!=null&&Dist(u,ally)>5&&ally.State.Health<ally.State.MaxHealth*.8f)goal=ally.Position;
            }
            if(CanRespawn(u.Team)&&CoreAlive((ArenaTeam)(1-(int)u.Team))&&t!=null&&t.IsCombatStructure&&t.State.Health>80&&!units.Any(v=>v.Team==u.Team&&v.Kind==BattleTargetKind.Minion&&v.State.Alive&&Dist(v,t)<12)){
                float distance=Dist(u,t);
                if(distance<10.5f){Steer(u,u.Position-t.Position,speed);return;}
                // Hold just outside tower range instead of oscillating in and out.
                // Ranged heroes can still engage if their real attack range permits.
                if(distance<12f){
                    if(thinking&&distance<=a.Kit.BasicRange&&ClearSight(u.Position,t.Position))Basic(u,t.Position-u.Position,null,0,t.Id);
                    return;
                }
            }
            // Bounded feints and flanks use visible opponents and nearby allies only.
            if(t!=null&&t.Kind==BattleTargetKind.Hero&&defense==null&&CanRespawn(u.Team)&&(int)Difficulty>=(int)ArenaDifficulty.Advanced){
                float d=Dist(u,t);
                bool allyNear=units.Any(v=>v!=u&&v.Team==u.Team&&v.Kind==BattleTargetKind.Hero&&v.State.Alive&&!v.Retreat&&Dist(v,u)<14);
                float flankBias=u.Team!=Player.Team&&!AutonomousTraining?learned.FlankBias:0;
                if(thinking&&allyNear&&hp>.60f&&d>4&&d<12&&Time>=memory.NextFeint&&style==BotStyle.Hunter){
                    memory.FeintUntil=Time+.7f;memory.NextFeint=Time+12;
                }
                if(Time<memory.FeintUntil&&allyNear&&d<14){Steer(u,u.Position-t.Position,speed);return;}
                if(thinking&&allyNear&&hp>.60f-flankBias&&d>5&&d<15&&(style==BotStyle.Hunter||style==BotStyle.Strategist)&&Time>=memory.FlankUntil){
                    memory.FlankUntil=Time+1.2f;memory.FlankSide=(u.Id%2==0?1:-1);memory.FlankTarget=t.Id;
                }
                if(Time<memory.FlankUntil&&memory.FlankTarget==t.Id&&d>5){
                    var forward=(t.Position-u.Position).normalized;var side=new Vector2(-forward.y,forward.x)*memory.FlankSide;
                    goal=u.Position+forward*4+side*3;
                }
            }
            if(t==null||Dist(u,t)>Mathf.Max(1.5f,a.Kit.BasicRange*.82f)||!ClearSight(u.Position,t.Position))Steer(u,goal-u.Position,speed);
            else if((int)Difficulty>=(int)ArenaDifficulty.Expert&&a.Kit.BasicRange>=8&&t.Kind==BattleTargetKind.Hero&&t.State.Kit.BasicRange<5&&Dist(u,t)<4)Steer(u,u.Position-t.Position,speed);
            if(t==null||!thinking||!IsVisibleTo(u.Team,t))return;
            var dir=t.Position-u.Position;Basic(u,dir,null,0,t.Id);
            if(supported||Finished)return;
            // One successful skill per decision, with kit-specific range and support conditions.
            int nearby=Enemies(a,10,Vector2.zero).Count;
            int wounded=Allies(a,9).Count(v=>v.Kit!=null&&v.Health<v.MaxHealth*.65f);
            if(memory.EnemyCastBursts>=3&&hp<.6f&&Dist(u,t)<6&&(u.Tactic==ArenaTactic.Renew||u.Tactic==ArenaTactic.CleansingLight)&&UseTactic(u,Vector2.zero))return;
            if(!ClearSight(u.Position,t.Position))return;
            var slot=BotPreferredSkill(a.Kit.Id,Dist(u,t),nearby,wounded,hp,t.State.Health/Mathf.Max(1,t.State.MaxHealth),memory.Pressure>.35f,BotDashSafe(u,dir));
            if(slot.HasValue&&TryHeroCast(u,slot.Value,dir))return;
            // Fall back to an actual damaging primary only, never blind dash/wall/support spam.
            string primary=a.Kit.Primary.Id;
            float range=primary=="groundbreaker"||primary=="resonance_wave"?6:primary=="vine_riff"?7.5f:primary=="pigment_bolt"?13:primary=="echo_lance"?12:primary=="question_sigil"?11:0;
            if(range>0&&Dist(u,t)<=range)TryHeroCast(u,SkillSlot.Primary,dir);
        }
        // Bounded retaliation, no pursuit, resource minting or construction override.
        private void DefendVillageWorker(BattleUnit worker){
            if(!worker.State.CanAttack(Time)||worker.VillageThreatId==0)return;
            if(Time>=worker.VillageThreatUntil){worker.VillageThreatId=0;return;}
            var threat=units.FirstOrDefault(v=>v.Id==worker.VillageThreatId&&v.Team!=worker.Team&&v.State.Alive);
            if(threat==null){worker.VillageThreatId=0;return;}
            if(Time-worker.LastAttack<1.3f||Dist(worker,threat)>3f||
                !IsVisibleTo(worker.Team,threat)||!ClearSight(worker.Position,threat.Position))return;
            if(ResolveHit(worker.State,threat.State,8f,true)){worker.AttackFacing=(threat.Position-worker.Position).normalized;worker.LastAttack=Time;}
        }
        private void Minion(BattleUnit u){
            if(!u.State.CanAttack(Time)&&!u.State.CanMove(Time))return;
            var s=MinionCombatRules.Stats(u.Role);
            // Explicit RTS targets may include enemy villagers; automatic lane waves keep
            // their existing worker protection and target priorities. Stop pursuing hidden targets.
            BattleUnit ordered=null;
            if(!IsAuthoritative&&u.PaidMinion&&u.ArmyAttackTargetId!=0){
                ordered=VisibleArmyTarget(u.ArmyAttackTargetId,u.Team);
                if(ordered==null||Time>=OfflineMatchRules.MatchLimit){u.ArmyAttackTargetId=0;ordered=null;}
            }
            var candidates=units.Where(v=>v!=u&&(v.Kind!=BattleTargetKind.Villager||v==ordered||!CoreAlive(v.Team)||Time>=OfflineMatchRules.MatchLimit)&&v.State.Alive&&Dist(u,v)<=s.RangeSourceUnits/40&&(v.Team==u.Team||IsVisibleTo(u.Team,v)&&ClearSight(u.Position,v.Position))).Select(v=>new BattleTarget(v.Id,v.Team,v.Kind,Dist(u,v)*40,true,Attackable(v),v.State.MaxHealth-v.State.Health));
            BattleTarget? target=ordered!=null&&Dist(u,ordered)*40<=s.RangeSourceUnits&&ClearSight(u.Position,ordered.Position)?
                new BattleTarget(ordered.Id,ordered.Team,ordered.Kind,Dist(u,ordered)*40,true,true):
                MinionCombatRules.Select(u.Role,u.Team,candidates,s.RangeSourceUnits);
            if(ordered!=null&&(!target.HasValue||target.Value.Id!=ordered.Id)){
                Steer(u,ordered.Position-u.Position,s.SpeedSourceUnits/40*(1+u.State.Buff("haste",Time))*(1-Mathf.Clamp(u.State.Buff("slow",Time),0,.45f)));return;
            }
            if(target.HasValue&&u.State.CanAttack(Time)){
                if(Time-u.LastAttack<s.Cooldown)return;
                var t=units.First(v=>v.Id==target.Value.Id);
                if(u.Role==MinionRole.Healer)t.State.Heal(s.HealAmount*u.Power);
                else{
                    Hit(u.State,t.State,MinionCombatRules.HitDamage(u.Role,u.Power,t.Kind,0));
                    if(s.SplashRadiusSourceUnits>0)foreach(var v in units.ToArray())if(v!=t&&v.Kind!=BattleTargetKind.Villager&&v.Team!=u.Team&&Attackable(v)&&Dist(t,v)*40<=s.SplashRadiusSourceUnits)Hit(u.State,v.State,MinionCombatRules.HitDamage(u.Role,u.Power,v.Kind,0));
                }
                u.AttackFacing=(t.Position-u.Position).normalized;u.LastAttackTargetPosition=t.Position;u.LastAttack=Time;return;
            }
            if(ordered!=null)return;
            var goal=LaneGoal(u);
            if(!IsAuthoritative&&!u.PaidMinion&&u.Role==MinionRole.Healer&&CoreAlive((ArenaTeam)(1-(int)u.Team))&&Time<OfflineMatchRules.MatchLimit){
                // Stay with the wounded wave rather than walk alone into the fortress.
                var ally=units.Where(v=>v!=u&&v.Team==u.Team&&v.Kind==BattleTargetKind.Minion&&v.Role!=MinionRole.Healer&&v.State.Alive&&v.Lane==u.Lane&&Dist(u,v)<=14f)
                    .OrderBy(v=>v.State.Health/v.State.MaxHealth).ThenBy(v=>Dist(u,v)).ThenBy(v=>v.Id).FirstOrDefault();
                if(ally!=null){
                    if(Dist(u,ally)<=s.RangeSourceUnits/40*.8f)return;
                    goal=ally.Position;
                }
            }else if(!CoreAlive((ArenaTeam)(1-(int)u.Team))||Time>=OfflineMatchRules.MatchLimit){var enemy=units.Where(v=>v.Team!=u.Team&&Attackable(v)).OrderBy(v=>Dist(u,v)).ThenBy(v=>v.Id).FirstOrDefault();if(enemy!=null)goal=enemy.Position;}
            // Only recruited soldiers receive RTS commands; automatic MOBA waves retain their lane AI.
            if(!IsAuthoritative&&u.PaidMinion&&TeamHasHumanController(u.Team)&&CoreAlive((ArenaTeam)(1-(int)u.Team))&&Time<OfflineMatchRules.MatchLimit){
                var order=u.IndividualOrder??playerArmyOrder;
                if(u.ArmyWaypoint.HasValue){goal=u.ArmyWaypoint.Value;if(Vector2.Distance(u.Position,goal)<1.5f){u.ArmyWaypoint=null;return;}}
                else if(order==VillageArmyOrder.HoldPosition)return;
                else if(order==VillageArmyOrder.GuardBase)goal=Base(u.Team)+new Vector2(u.Team==ArenaTeam.Lux?8:-8,0);
                else if(order==VillageArmyOrder.FollowHero){if(!Player.State.Alive)return;goal=Player.Position;}
                if(order!=VillageArmyOrder.Advance&&!u.ArmyWaypoint.HasValue&&Vector2.Distance(u.Position,goal)<3f)return;
            }
            var heading=goal-u.Position;
            if(!IsAuthoritative&&u.PaidMinion&&heading.sqrMagnitude>2.25f){Vector2 repel=Vector2.zero;foreach(var ally in units){if(ally==u||!ally.State.Alive||ally.Team!=u.Team||!ally.PaidMinion)continue;var d=u.Position-ally.Position;float sq=d.sqrMagnitude;if(sq>.001f&&sq<5.76f)repel+=d.normalized*(1-Mathf.Sqrt(sq)/2.4f);}if(repel.sqrMagnitude>0)heading=heading.normalized*3+Vector2.ClampMagnitude(repel,1.4f);}
            Steer(u,heading,s.SpeedSourceUnits/40*(1+u.State.Buff("haste",Time))*(1-Mathf.Clamp(u.State.Buff("slow",Time),0,.45f)));
        }
        private IEnumerable<BattleUnit> ActiveTowers(ArenaTeam team)=>units.Where(u=>u.Team==team&&u.Kind==BattleTargetKind.Structure&&!u.Core&&!u.Temporary&&!u.IsVillageBuilding&&u.State.Alive);
        public int LowestTowerLevel(ArenaTeam team)=>ActiveTowers(team).Select(u=>u.TowerLevel).DefaultIfEmpty(0).Min();
        public bool UpgradeTower(ArenaTeam team,int expectedLevel,float hpFraction,float damageFraction){
            if(!ExecutingJob(team,VillageEffect.Build)||expectedLevel<1||expectedLevel>=5||hpFraction<0||damageFraction<0||float.IsNaN(hpFraction)||float.IsNaN(damageFraction)||float.IsInfinity(hpFraction)||float.IsInfinity(damageFraction))return false;
            var t=ActiveTowers(team).Where(u=>u.TowerLevel==expectedLevel).OrderBy(u=>u.Id).FirstOrDefault();
            if(t==null)return false;float gain=t.State.MaxHealth*hpFraction;t.State.MaxHealth+=gain;t.State.Health+=gain;t.TowerLevel++;t.TowerDamageMultiplier+=damageFraction;return true;
        }
        public bool Deploy(ArenaTeam team,ArenaLane lane,int count,float power){
            if(!ExecutingJob(team,VillageEffect.Train)||!Enum.IsDefined(typeof(ArenaLane),lane)||count<1||count>2||power<=0||float.IsNaN(power)||float.IsInfinity(power)||MinionCount(team)+count>FactionMinionLimit||PopulationUsed(team)+count>PopulationCapacity(team))return false;
            var site=IsAuthoritative?ProductionSite(team):MilitarySite(team);if(site==null)return false;
            if(!IsAuthoritative&&!units.Any(u=>u.Team==team&&u.State.Alive&&u.IsHouse))return false;
            var trainer=units.FirstOrDefault(u=>u.Team==team&&u.State.Alive&&u.Villager?.Alive==true&&u.Villager.Job.Effect==VillageEffect.Train);
            if(trainer==null||trainer.Villager.Remaining>0||!trainer.State.CanCast(Time))return false;
            // Reserve every valid exit before committing any paid troop in this batch.
            Vector2[] reserved=null;if(!IsAuthoritative&&!TryPaidSpawnSites(team,site.Position,count,out reserved))return false;
            power*=HeroRoles.ArmyMultiplier(RoleNearby(team,site.Position,"phan"),RoleNearby(team,site.Position,"christian"),IsAuthoritative);
            for(int i=0;i<count;i++){
                var role=IsAuthoritative?MinionRole.Infantry:TeamHasHumanController(team)?playerMilitaryRole:(MinionRole)((waves.Wave+(int)lane+i)%5);
                WildernessKind? creature=null;
                if(!IsAuthoritative){if(TeamHasHumanController(team))creature=PlayerCreatureContract;else if(creatureContracts[(int)team].Count>0){var choices=creatureContracts[(int)team].OrderBy(x=>x).ToArray();creature=choices[(waves.Wave+i)%choices.Length];}if(creature.HasValue)role=CreatureRole(creature.Value);}
                if(!Spawn(new MinionSpawn(team,lane,role,waves.Wave,Time,power),IsAuthoritative?site.Position:reserved[i],true,creature,!IsAuthoritative))return false;
            }
            return true;
        }
        public bool HealNearBase(ArenaTeam team,float amount,float radiusSourceUnits){
            if(!ExecutingJob(team,VillageEffect.Heal)||amount<=0||radiusSourceUnits<=0||float.IsNaN(amount)||float.IsInfinity(amount)||float.IsNaN(radiusSourceUnits)||float.IsInfinity(radiusSourceUnits))return false;
            bool healed=false;
            foreach(var u in units)if(u.Team==team&&u.State.Alive&&(u.Kind==BattleTargetKind.Minion||u.Kind==BattleTargetKind.Structure)&&Vector2.Distance(u.Position,Base(team))*40<=radiusSourceUnits){float before=u.State.Health;u.State.Heal(amount);healed|=u.State.Health>before;}
            return healed;
        }
        public bool GiveItem(ArenaTeam team,VillageItem item,float power){
            if(!ExecutingJob(team,VillageEffect.Supply)||power<=0||float.IsNaN(power)||float.IsInfinity(power))return false;bool given=false;
            foreach(var u in units)if(u.Team==team&&u.Kind==BattleTargetKind.Hero&&u.State.Alive){
                var s=u.State;
                switch(item){
                    case VillageItem.Heal:float before=s.Health;s.Heal(s.MaxHealth*.10f*power);given|=s.Health>before;break;
                    case VillageItem.Shield:given|=s.AddTemporaryShield(s.MaxHealth*.08f*power,Time+8,Time)>0;break;
                    case VillageItem.Boost:s.Set("fury",.10f,Time+8,Time);given=true;break;
                    default:return false;
                }
            }
            return given;
        }
        public bool CraftAtFront(ArenaTeam team,VillageItem item){
            if(!ExecutingJob(team,VillageEffect.Craft))return false;
            var front=units.Where(u=>u.Team==team&&u.Kind==BattleTargetKind.Minion&&u.State.Alive).OrderByDescending(u=>team==ArenaTeam.Lux?u.Position.x:Width-u.Position.x).ThenBy(u=>u.Id).FirstOrDefault();
            if(front==null)return false;
            var foes=units.Where(u=>u.Team!=team&&u.Kind==BattleTargetKind.Minion&&Attackable(u)&&Dist(u,front)*40<=180&&ClearSight(front.Position,u.Position)).ToArray();bool applied=false;
            switch(item){
                case VillageItem.Bomb:foreach(var u in foes)applied|=Hit(front.State,u.State,80);break;
                case VillageItem.Poison:foreach(var u in foes)if(Hit(front.State,u.State,40)){u.State.Set("slow",.2f,Time+4,Time);applied=true;}break;
                case VillageItem.ArmorBreak:foreach(var u in foes){u.State.Set("armor_break",.2f,Time+6,Time);applied=true;}break;
                case VillageItem.Rage:foreach(var u in units)if(u.Team==team&&u.Kind==BattleTargetKind.Minion&&u.State.Alive&&Dist(u,front)*40<=250){u.State.Set("fury",.25f,Time+6,Time);applied=true;}break;
                default:return false;
            }
            return applied;
        }
        public int ReviveRecent(ArenaTeam team,int maxCount,float seconds,float healthFraction){
            if(!ExecutingJob(team,VillageEffect.Revive)||maxCount<=0||seconds<=0||float.IsNaN(seconds)||float.IsInfinity(seconds)||healthFraction<=0||healthFraction>1||float.IsNaN(healthFraction))return 0;
            var reviver=units.FirstOrDefault(u=>u.Team==team&&u.State.Alive&&u.Villager?.Alive==true&&u.Villager.Job.Effect==VillageEffect.Revive);
            if(reviver==null||reviver.Villager.Remaining>0||!reviver.State.CanCast(Time))return 0;
            int count=0;int capacity=FactionMinionLimit-MinionCount(team);
            for(int i=fallen.Count-1;i>=0&&count<maxCount&&count<capacity;i--){
                var f=fallen[i];if(f.Team!=team||Time-f.Time>seconds||f.Paid&&PopulationUsed(team)>=PopulationCapacity(team))continue;
                var state=new SkillActor(f.Health);state.Health=f.Health*healthFraction;
                var u=Add(team,BattleTargetKind.Minion,state,f.Position,f.Lane,role:f.Role);u.Power=f.Power;u.PaidMinion=f.Paid;u.RecruitedCreature=f.Creature;u.RevivedMinion=true;fallen.RemoveAt(i);count++;
            }
            return count;
        }
        private void HeroPassives(){
            var heroes=units.Where(u=>u.Kind==BattleTargetKind.Hero&&u.State.Alive).ToArray();
            foreach(var u in heroes){
                var a=u.State;var id=a.Kit.Id;
                if(id=="phan"){
                    bool near=units.Any(v=>v.Team==u.Team&&v.Kind==BattleTargetKind.Structure&&v.State.Alive&&Dist(u,v)<=6.25f);
                    if(Time>=u.ResolveAt){u.ResolveStacks=Mathf.Clamp(u.ResolveStacks+(near?1:-1),0,5);u.ResolveAt=Time+(near?1:3);}
                    a.Heal(.1f*u.ResolveStacks*Step);
                }else if(id=="van"){
                    var friends=heroes.Where(v=>v!=u&&v.Team==u.Team&&Dist(u,v)<=7.5f).ToArray();
                    if(friends.Length>0){a.Set("guard",.12f,Time+.2f,Time);a.Heal(.4f*Step);}
                    foreach(var friend in friends){friend.State.Set("guard",.12f,Time+.2f,Time);friend.State.Heal(.4f*Step);}
                }else if(id=="christian"){
                    foreach(var friend in heroes)if(friend!=u&&friend.Team==u.Team&&Dist(u,friend)<=8.75f)friend.State.Heal(friend.State.MaxHealth*.01f*Step);
                }else if(id=="lhen"){
                    if(Time>=u.HarmonyAt&&heroes.Any(v=>v!=u&&v.Team==u.Team&&Dist(u,v)<=8)){a.HarmonyStacks=Math.Min(5,a.HarmonyStacks+1);u.HarmonyAt=Time+2;}
                }else if(id=="ace"){
                    if(a.TriageSequence>u.TriageSeen){u.TriageSeen=a.TriageSequence;u.TriageOrigin=u.Position;u.TriageUntil=a.LastCastAt+10;u.TriageUsed=false;}
                    if(a.Buff("triage",Time)<=0||Time>=u.TriageUntil)continue;
                    foreach(var friend in units.Where(v=>v.Team==u.Team&&v.Kind==BattleTargetKind.Hero&&Vector2.Distance(v.Position,u.TriageOrigin)<=8.75f).OrderBy(v=>v.Id)){
                        if(friend.State.Alive)friend.State.Heal(4*Step);
                        else if(!u.TriageUsed&&CanRespawn(friend.Team)){friend.State.Respawn();friend.State.Health=friend.State.MaxHealth*.5f;friend.RespawnAt=0;friend.RecallEnds=0;friend.Retreat=false;u.TriageUsed=true;}
                    }
                }
            }
        }
        private void VillageAuras(){
            foreach(var u in units){
                if(u.Kind!=BattleTargetKind.Hero||!u.State.Alive||Vector2.Distance(u.Position,Base(u.Team))*40>700)continue;
                var workers=units.Where(v=>v.Team==u.Team&&v.Villager?.Alive==true&&v.State.CanCast(Time)&&Dist(u,v)<=17.5f);
                foreach(var worker in workers){var m=worker.Villager;
                    if(m.Job.Effect==VillageEffect.Heal)u.State.Heal(2*m.Power);
                    else if(m.Job.Effect==VillageEffect.Revive)u.State.Set("fury",.05f*m.Power,Time+1.5f,Time);
                    else if(m.Job.Effect==VillageEffect.Build&&worker.Construction==null)u.State.Set("guard",.05f*m.Power,Time+1.5f,Time);
                }
            }
        }
        private void Structure(BattleUnit u){
            if(!u.IsCombatStructure||!u.State.CanAttack(Time)||Time-u.LastAttack<1)return;
            bool guardian=!u.Core&&!u.Temporary;
            var t=units.Where(v=>v.Team!=u.Team&&Attackable(v)&&(IsAuthoritative||v.State.Buff("invulnerable",Time)<=0)&&Dist(u,v)<=10&&IsVisibleTo(u.Team,v)&&ClearSight(u.Position,v.Position))
                .OrderBy(v=>OfflineMatchRules.TowerPriority(v.Kind,guardian&&v.Id==u.AggressorId&&Time<u.AggroUntil))
                .ThenBy(v=>Dist(u,v)).ThenBy(v=>v.Id).FirstOrDefault();
            if(t==null){u.LastTowerTarget=0;u.ConsecutiveTowerHits=0;return;}
            int hits=guardian&&t.Kind==BattleTargetKind.Hero&&u.LastTowerTarget==t.Id?u.ConsecutiveTowerHits:0;
            float multiplier=guardian&&t.Kind==BattleTargetKind.Hero?OfflineMatchRules.TowerRamp(hits):1;
            if(Hit(u.State,t.State,u.AttackDamage*u.TowerDamageMultiplier*multiplier)){
                u.LastAttackTargetPosition=t.Position;u.AttackFacing=(t.Position-u.Position).normalized;u.LastAttack=Time;u.LastTowerTarget=t.Id;u.ConsecutiveTowerHits=Math.Min(4,hits+1);
            }
        }
    }
}
