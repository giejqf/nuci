# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=lxc
NUCI_APP_TITLE:=NuCI app: LXC containers
NUCI_APP_DEPENDS:=+lxc-config +lxc-ls +lxc-info +lxc-start +lxc-stop +lxc-freeze +lxc-unfreeze +lxc-destroy +lxc-create +ca-bundle +xz +coreutils-timeout
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
$(eval $(call BuildPackage,$(PKG_NAME)))
