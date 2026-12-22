using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AspNetLearning.Data.Migrations
{
    public partial class AddChatMessageEditVersion : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "EditVersion",
                table: "chat_messages",
                type: "integer",
                nullable: false,
                defaultValue: 0);
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "EditVersion",
                table: "chat_messages");
        }
    }
}
